// CODE slot: "combat"
// Fighter AI: monsterhunt sync, peel-first targeting, class rotations, kiting, merchant handoff.

function entity_skipped(id) {
	return !!(id && STATE.skip_entities[id] && Date.now() < STATE.skip_entities[id]);
}

function free_or_ours(monster) {
	if (!monster || monster.dead || monster.visible === false) return false;
	if (entity_skipped(monster.id)) return false;
	return !monster.target || party_has(monster.target) || monster.target === character.name;
}

function check_stuck_target(target) {
	if (!target) {
		STATE.target_watch.id = null;
		return false;
	}
	var now = Date.now();
	if (STATE.target_watch.id !== target.id) {
		STATE.target_watch = { id: target.id, hp: target.hp, since: now };
		return false;
	}
	if (target.hp < STATE.target_watch.hp) {
		STATE.target_watch.hp = target.hp;
		STATE.target_watch.since = now;
		return false;
	}
	// If target hasn't lost any HP after 15s while in range, skip it for 60s
	if (is_in_range(target) && now - STATE.target_watch.since > 15000) {
		STATE.skip_entities[target.id] = now + 60000;
		STATE.target_watch.id = null;
		STATE.focus.id = null;
		change_target(null);
		note("Skipping unkillable/evading " + target.mtype);
		return true;
	}
	return false;
}

function matches_farm(monster, ev) {
	if (!monster) return false;
	if (ev) return ev.cfg.any_mob ? true : monster.mtype === ev.name;
	return monster.mtype === chosen_farm();
}

function find_peel_target() {
	var best = null;
	var best_d = 999999;
	for (var id in parent.entities) {
		var m = parent.entities[id];
		if (!m || m.type !== "monster" || m.dead || !m.visible) continue;
		if (!m.target || !is_fighter(m.target)) continue;
		var ally = m.target === character.name ? character : get_player(m.target);
		if (!ally || ally.ctype === "warrior") continue;
		var d = distance(character, m);
		if (d < best_d) {
			best_d = d;
			best = m;
		}
	}
	return best;
}

function find_party_aggro_target(ev) {
	var best = null;
	var best_d = 999999;
	for (var id in parent.entities) {
		var m = parent.entities[id];
		if (!m || m.type !== "monster" || m.dead || !m.visible) continue;
		if (!m.target || !party_has(m.target)) continue;
		if (!ev && !matches_farm(m, null) && distance(character, m) > 350) continue;
		var d = distance(character, m);
		if (d < best_d) {
			best_d = d;
			best = m;
		}
	}
	return best;
}

function leader_pick(ev) {
	var peel = find_peel_target();
	if (peel) {
		change_target(peel);
		return peel;
	}
	var current = get_targeted_monster();
	if (current && matches_farm(current, ev) && free_or_ours(current)) return current;

	var aggro = find_party_aggro_target(ev);
	if (aggro) {
		change_target(aggro);
		return aggro;
	}

	if (!healer_ready()) return null;
	var nearest = nearest_safe_mob(ev);
	if (!nearest) return null;
	change_target(nearest);
	return nearest;
}

function healer_ready() {
	if (character.name === CONFIG.HEALER) return true;
	var healer = get_player(CONFIG.HEALER);
	if (!healer || healer.rip) return false;
	if (healer.hp < healer.max_hp * 0.6 || healer.mp < healer.max_mp * 0.3) return false;
	return distance(character, healer) <= CONFIG.COMBAT.regroup_radius;
}

function near_danger(monster) {
	for (var id in parent.entities) {
		var other = parent.entities[id];
		if (!other || other.type !== "monster" || other.dead || other === monster) continue;
		if (CONFIG.COMBAT.danger.indexOf(other.mtype) === -1) continue;
		if (distance(other, monster) < CONFIG.COMBAT.danger_radius) return true;
	}
	return false;
}

function nearest_safe_mob(ev) {
	var type = null;
	if (ev && !ev.cfg.any_mob) type = ev.name;
	else if (!ev) type = chosen_farm();
	var best = null;
	var best_d = 999999;
	for (var id in parent.entities) {
		var m = parent.entities[id];
		if (!m || m.type !== "monster" || m.dead || !m.visible) continue;
		if (type && m.mtype !== type) continue;
		if (!type && CONFIG.COMBAT.danger.indexOf(m.mtype) !== -1) continue;
		if (m.target || entity_skipped(m.id)) continue;
		if (!can_move_to(m) || near_danger(m)) continue;
		var d = distance(character, m);
		if (d < best_d) {
			best_d = d;
			best = m;
		}
	}
	return best;
}

// A follower who lost the leader walks back instead of fighting alone.
function stray_spot(ev) {
	if (is_leader() || ev || !STATE.hunt.map || Date.now() - (STATE.hunt.at || 0) > 15000) return null;
	if (get_player(CONFIG.LEADER)) return null;
	return { map: STATE.hunt.map, x: STATE.hunt.x, y: STATE.hunt.y };
}

function shared_target(ev) {
	if (is_leader()) return leader_pick(ev);

	// Use leader focus if fresh and visible
	if (STATE.focus.id && Date.now() - STATE.focus.at < 5000) {
		var focused = get_entity(STATE.focus.id);
		if (focused && focused.type === "monster" && !focused.dead && focused.visible && free_or_ours(focused)) {
			var mine = get_targeted_monster();
			if (!mine || mine.id !== focused.id) change_target(focused);
			return focused;
		}
	}

	// Self-defense / local assist during turn-in or if leader is away
	var aggro = find_party_aggro_target(ev);
	if (aggro) {
		change_target(aggro);
		return aggro;
	}
	if (STATE.hunt.phase === "turnin" || ev) {
		var local = nearest_safe_mob(ev);
		if (local) {
			change_target(local);
			return local;
		}
	}
	return null;
}

async function publish_hunt() {
	if (!is_leader()) return;
	var hunt = character.s && character.s.monsterhunt;
	var phase = "farm";
	var id = null;
	if (CONFIG.HUNT.enabled) {
		if (!hunt || hunt.c === 0) {
			phase = "turnin";
		} else if (same_realm(hunt.sn) && !hunt_too_hard(hunt.id) && !farm_blocked(hunt.id)) {
			phase = "fight";
			id = hunt.id;
		}
	}
	var key = phase + ":" + id + ":" + character.map;
	if (key === STATE.hunt.last_sent && Date.now() - STATE.hunt.last_sent_at < 3000) return;
	STATE.hunt.last_sent = key;
	STATE.hunt.last_sent_at = Date.now();
	var others = CONFIG.FIGHTERS.filter(function (n) { return n !== character.name; });
	await send_cm_safe(others, {
		task: "hunt",
		phase: phase,
		id: id,
		map: character.map,
		x: Math.round(character.x),
		y: Math.round(character.y)
	});
}

async function maybe_daisy(ev) {
	if (!CONFIG.HUNT.enabled || !is_leader() || ev) return false;
	var hunt = character.s && character.s.monsterhunt;
	if (hunt && hunt.c > 0) return false;
	set_message(hunt && hunt.c === 0 ? "Turn in" : "Daisy");
	if (is_moving(character) || Date.now() < STATE.next_daisy) return true;
	STATE.next_daisy = Date.now() + 18000;
	try {
		await smart_move("monsterhunter");
		var result = await interact("monsterhunt");
		if (result && result.completed) note("Hunt complete");
		if (result && result.started) note("Hunt: " + ((character.s.monsterhunt && character.s.monsterhunt.id) || ""));
	} catch (error) {
		note("Daisy: " + ((error && error.reason) || error));
	}
	return true;
}

async function publish_focus(target) {
	if (!target || !is_leader()) return;
	if (target.id === STATE.focus.last_sent && Date.now() - STATE.focus.last_sent_at < 1000) return;
	STATE.focus.last_sent = target.id;
	STATE.focus.last_sent_at = Date.now();
	var others = CONFIG.FIGHTERS.filter(function (n) { return n !== character.name; });
	await send_cm_safe(others, {
		task: "focus",
		id: target.id,
		map: character.map,
		x: Math.round(character.x),
		y: Math.round(character.y)
	});
}

// --- Class Rotations ---

async function priest_tick(target) {
	var members = [];
	var lowest = null;
	var hurt = 0;

	for (var i = 0; i < CONFIG.PARTY.length; i++) {
		var p = CONFIG.PARTY[i] === character.name ? character : get_player(CONFIG.PARTY[i]);
		if (!p || p.rip) continue;
		if (p !== character && !is_in_range(p, "heal")) continue;
		members.push(p);
		var ratio = p.hp / p.max_hp;
		if (ratio < CONFIG.COMBAT.priest_heal_ratio) hurt++;
		if (!lowest || ratio < lowest.hp / lowest.max_hp) lowest = p;
	}

	await try_skill("darkblessing");

	// Revive fallen fighter if we have essenceoflife
	if (locate_item("essenceoflife") !== -1) {
		for (var r = 0; r < CONFIG.FIGHTERS.length; r++) {
			if (CONFIG.FIGHTERS[r] === character.name) continue;
			var fallen = get_player(CONFIG.FIGHTERS[r]);
			if (fallen && fallen.rip && is_in_range(fallen, "revive")) {
				await try_skill("revive", fallen);
				break;
			}
		}
	}

	// Absorb aggro if ally is critical, has aggro, and priest is healthy
	if (lowest && lowest !== character &&
		lowest.hp / lowest.max_hp < CONFIG.COMBAT.priest_absorb_ratio &&
		character.hp / character.max_hp > 0.70 &&
		get_nearest_monster({ target: lowest.name })) {
		await try_skill("absorb", lowest);
	}

	// Party heal when multiple hurt or one is low
	if (lowest && (hurt >= 2 || lowest.hp / lowest.max_hp < CONFIG.COMBAT.priest_party_heal_ratio)) {
		await try_skill("partyheal");
	}

	// Single-target heal (shares attack cooldown)
	var healed = false;
	if (lowest && lowest.hp / lowest.max_hp < CONFIG.COMBAT.priest_heal_ratio && can_heal(lowest)) {
		try {
			await heal(lowest);
			reduce_cooldown("attack", Math.min(100, character.ping * 0.9));
			healed = true;
		} catch (error) {}
	}

	if (target && free_or_ours(target) && target.hp > 1500 && !(target.s && target.s.cursed)) {
		await try_skill("curse", target);
	}
	return healed;
}

async function warrior_tick(target) {
	if (character.hp / character.max_hp < 0.55) await try_skill("hardshell");
	await try_skill("warcry");
	if (target && !is_in_range(target)) await try_skill("charge");

	var peel = find_peel_target();
	if (peel) await try_skill("taunt", peel);
	else if (target && target.target !== character.name) await try_skill("taunt", target);

	if (CONFIG.COMBAT.allow_aoe && target && is_in_range(target, "cleave")) {
		await try_skill("cleave");
	}
}

async function ranger_tick(target) {
	if (!target) return;
	if (target.hp > 1500 && !(target.s && target.s.marked)) {
		await try_skill("huntersmark", target);
	}
	var poison_slot = locate_item("poison");
	if (poison_slot !== -1 && target.hp > 1500 && !(target.s && target.s.poisoned)) {
		await try_skill("poisonarrow", target, poison_slot);
	}
	if ((target.armor || 0) > 250 && !is_on_cooldown("attack")) {
		await try_skill("piercingshot", target);
	}
	if (target.hp > 2000) await try_skill("supershot", target);
}

async function mage_tick(target) {
	// Energize priest or low-MP ally
	if (character.mp / character.max_mp > 0.60) {
		for (var i = 0; i < CONFIG.FIGHTERS.length; i++) {
			if (CONFIG.FIGHTERS[i] === character.name) continue;
			var ally = get_player(CONFIG.FIGHTERS[i]);
			if (ally && !ally.rip && ally.mp / ally.max_mp < 0.50 && is_in_range(ally, "energize")) {
				await try_skill("energize", ally);
				break;
			}
		}
	}
	if (!target) return;
	if (character.mp / character.max_mp > 0.65 && target.hp > 1500) {
		await try_skill("burst", target);
	}
	if (character.hp / character.max_hp < 0.25 && target.target === character.name) {
		var dx = character.x - target.x;
		var dy = character.y - target.y;
		var len = Math.hypot(dx, dy) || 1;
		await try_skill("blink", [character.x + (dx / len) * 180, character.y + (dy / len) * 180]);
	}
}

// --- Retreat ---

function try_retreat() {
	var ratio = character.ctype === "warrior" ? CONFIG.COMBAT.warrior_retreat_hp_ratio : CONFIG.COMBAT.retreat_hp_ratio;
	if (character.hp / character.max_hp >= ratio) return false;
	var threat = get_nearest_monster({ target: character.name });
	if (!threat) return false;

	var healer = character.name === CONFIG.HEALER ? null : get_player(CONFIG.HEALER);
	var nx, ny;
	if (healer && !healer.rip && distance(character, healer) > 60 && distance(threat, healer) > 80) {
		nx = healer.x;
		ny = healer.y;
	} else {
		var dx = character.x - threat.x;
		var dy = character.y - threat.y;
		var len = Math.hypot(dx, dy) || 1;
		nx = character.x + (dx / len) * 150;
		ny = character.y + (dy / len) * 150;
	}
	if (!can_move_to(nx, ny)) return false;
	set_message("Retreat");
	move(nx, ny);
	return true;
}

// --- Merchant Coordination & Fallback Supply ---

function report_status_to_merchant() {
	var hp = quantity(CONFIG.POTS.hp);
	var mp = quantity(CONFIG.POTS.mp);
	var mluck_ms = (character.s && character.s.mluck && character.s.mluck.ms) || 0;
	var urgent = hp < CONFIG.POTS.fighter_low || mp < CONFIG.POTS.fighter_low || character.esize <= 8;
	var interval = urgent ? 3000 : 8000;
	if (Date.now() < STATE.next_status_cm) return;
	STATE.next_status_cm = Date.now() + interval;

	send_cm_safe(CONFIG.MERCHANT, {
		task: "status",
		who: character.name,
		map: character.map,
		x: Math.round(character.x),
		y: Math.round(character.y),
		hp: hp,
		mp: mp,
		esize: character.esize,
		gold: character.gold,
		mluck_ms: mluck_ms
	});
}

async function handoff_to_merchant() {
	var merch = get_player(CONFIG.MERCHANT);
	if (!merch || merch.rip || distance(character, merch) > 260) return;

	var excess_gold = character.gold - CONFIG.GOLD.fighter_keep;
	if (excess_gold > 10000) {
		try { await send_gold(CONFIG.MERCHANT, excess_gold); } catch (error) {}
	}

	var sent = 0;
	for (var i = 0; i < character.items.length && sent < 6; i++) {
		var item = character.items[i];
		if (!item || item.l || CONFIG.KEEP.fighter[item.name]) continue;
		try {
			await send_item(CONFIG.MERCHANT, i, item.q || 1);
			sent++;
		} catch (error) {
			break;
		}
	}
}

async function fighter_emergency_supply(ev) {
	if (CONFIG.MERCHANT_TRIPS && Date.now() - STATE.merchant_seen_at < 90000) return false;
	if (Date.now() < STATE.next_supply) return false;

	var low_pots = quantity(CONFIG.POTS.hp) < CONFIG.POTS.fighter_critical ||
		quantity(CONFIG.POTS.mp) < CONFIG.POTS.fighter_critical;
	var full_bags = character.esize <= 2;
	if (ev && !low_pots) return false;
	if (!low_pots && !full_bags) return false;
	if (!low_pots && full_bags && someone_in_bank()) return false;

	STATE.next_supply = Date.now() + 25000;
	var claimed = false;
	try {
		if (low_pots && character.gold >= 50000) {
			set_message("Emergency pots");
			await smart_move("potions");
			if (quantity(CONFIG.POTS.hp) < CONFIG.POTS.fighter_target) {
				await buy_with_gold(CONFIG.POTS.hp, CONFIG.POTS.fighter_target - quantity(CONFIG.POTS.hp));
			}
			if (quantity(CONFIG.POTS.mp) < CONFIG.POTS.fighter_target) {
				await buy_with_gold(CONFIG.POTS.mp, CONFIG.POTS.fighter_target - quantity(CONFIG.POTS.mp));
			}
		}
		if (character.esize <= 4 && !someone_in_bank()) {
			send_cm_safe(CONFIG.PARTY, { task: "bank", who: character.name });
			STATE.bank_holder = character.name;
			STATE.bank_holder_at = Date.now();
			claimed = true;
			set_message("Emergency bank");
			await smart_move("bank");
			for (var pass = 0; pass < 42; pass++) {
				var slot = -1;
				for (var i = 0; i < character.items.length; i++) {
					var item = character.items[i];
					if (!item || item.l || CONFIG.KEEP.fighter[item.name]) continue;
					slot = i;
					break;
				}
				if (slot === -1) break;
				await bank_store(slot);
			}
		}
	} catch (error) {
		note("supply: " + ((error && error.reason) || error));
	} finally {
		if (claimed) {
			STATE.bank_holder = null;
			send_cm_safe(CONFIG.PARTY, { task: "bank-free", who: character.name });
		}
	}
	return true;
}

// --- Main Fighter Tick ---

async function fighter_tick() {
	if (await handle_death()) return;
	STATE.attempt = chosen_farm();

	await recover();
	auto_start_party();
	ensure_party();
	report_status_to_merchant();
	await handoff_to_merchant();

	var ev = live_event();
	if (await fighter_emergency_supply(ev)) return;
	if (await leave_finished_event()) return;

	await publish_hunt();
	if (await maybe_daisy(ev)) return;
	if (await travel_to_event(ev)) return;

	if (character.esize > 0) loot();

	var stray = stray_spot(ev);
	var target = stray ? null : shared_target(ev);
	if (check_stuck_target(target)) target = null;
	if (is_leader()) await publish_focus(target);

	var healed = false;
	if (character.ctype === "priest") healed = await priest_tick(target);
	else if (character.ctype === "warrior") await warrior_tick(target);
	else if (character.ctype === "ranger") await ranger_tick(target);
	else if (character.ctype === "mage") await mage_tick(target);

	if (stray) {
		set_message("Regroup");
		await go_to(stray, 100);
		return;
	}
	if (try_retreat()) return;

	if (!target) {
		var farm_type = chosen_farm();
		set_message(ev ? ev.name : (STATE.hunt.phase === "turnin" ? "Hold" : farm_type));

		if (!is_leader()) {
			var leader = get_player(CONFIG.LEADER);
			if (leader && !leader.rip) {
				if (distance(character, leader) > 120) await go_to({ x: leader.x, y: leader.y }, 80);
				return;
			}
			// Cross-map follow to leader's last broadcast spot during active fight
			if (STATE.hunt.phase === "fight" && STATE.hunt.map && STATE.hunt.id) {
				await go_to({ map: STATE.hunt.map, x: STATE.hunt.x, y: STATE.hunt.y }, 100);
				return;
			}
			// During turn-in, stay put instead of running back to squigtoads
			if (STATE.hunt.phase === "turnin") return;
		}

		if (ev && ev.state && ev.state.map && ev.state.x !== undefined) {
			await go_to({ map: ev.state.map, x: ev.state.x, y: ev.state.y }, 120);
		} else if (!ev) {
			await go_to(farm_type);
		}
		return;
	}

	if (!is_in_range(target)) {
		set_message("Chase");
		await go_to({ x: target.x, y: target.y }, Math.max(20, character.range * 0.7));
		return;
	}

	if (is_moving(character)) stop("move");
	set_message("Fight");

	if (!healed && can_attack(target)) {
		try {
			await attack(target);
			reduce_cooldown("attack", Math.min(100, character.ping * 0.9));
		} catch (error) {
			note("attack: " + ((error && error.reason) || error));
		}
	}
}
