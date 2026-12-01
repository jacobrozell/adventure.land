// CODE slot: "merchant"
// Autonomous merchant: mluck & pot delivery, loot pickup, selling, exchange, safe upgrade/compound, banking.

function merchant_ping_fighters() {
	if (Date.now() < STATE.next_merchant_ping) return;
	STATE.next_merchant_ping = Date.now() + 20000;
	send_cm_safe(CONFIG.FIGHTERS, { task: "merchant_ping" });
}

function fighter_needs_service(name) {
	var r = STATE.roster[name];
	if (!r || Date.now() - r.at > 90000 || !r.map) return false;
	if (Date.now() - (STATE.last_serviced[name] || 0) < 45000) return false;
	var map_def = G.maps && G.maps[r.map];
	if (map_def && (map_def.event || map_def.instance || map_def.pvp)) return false;
	if (r.hp < CONFIG.POTS.fighter_low || r.mp < CONFIG.POTS.fighter_low) return true;
	if (r.esize <= 8) return true;
	if (r.gold > CONFIG.GOLD.fighter_keep + 200000) return true;
	if (r.mluck_ms < 15 * 60 * 1000) return true;
	return false;
}

function fighters_needing_service() {
	var list = [];
	for (var i = 0; i < CONFIG.FIGHTERS.length; i++) {
		if (fighter_needs_service(CONFIG.FIGHTERS[i])) list.push(CONFIG.FIGHTERS[i]);
	}
	return list;
}

function ensure_stand_closed() {
	if (character.stand) {
		try { close_stand(); } catch (error) {}
	}
}

async function merchant_restock_pots() {
	var need_hp = quantity(CONFIG.POTS.hp) < CONFIG.POTS.merchant_min;
	var need_mp = quantity(CONFIG.POTS.mp) < CONFIG.POTS.merchant_min;
	if (!need_hp && !need_mp) return false;
	if (character.gold < 100000) return false;
	ensure_stand_closed();
	set_message("Restock");
	await smart_move("potions");
	if (quantity(CONFIG.POTS.hp) < CONFIG.POTS.merchant_stock) {
		await buy_with_gold(CONFIG.POTS.hp, CONFIG.POTS.merchant_stock - quantity(CONFIG.POTS.hp));
	}
	if (quantity(CONFIG.POTS.mp) < CONFIG.POTS.merchant_stock) {
		await buy_with_gold(CONFIG.POTS.mp, CONFIG.POTS.merchant_stock - quantity(CONFIG.POTS.mp));
	}
	return true;
}

async function service_fighters(names) {
	ensure_stand_closed();
	await merchant_restock_pots();

	for (var i = 0; i < names.length; i++) {
		var name = names[i];
		var r = STATE.roster[name];
		if (!r || !r.map) continue;
		if (character.esize <= 3) break;

		set_message("-> " + name);
		try {
			await smart_move({ map: r.map, x: r.x, y: r.y });
		} catch (error) {
			continue;
		}

		var person = get_player(name);
		if (!person || person.rip || distance(character, person) > 300) continue;

		// Refresh mluck
		if (!is_on_cooldown("mluck") && character.mp >= 10 && is_in_range(person, "mluck")) {
			try { await use_skill("mluck", person); } catch (error) {}
		}

		// Top up potions
		var hp_need = Math.max(0, CONFIG.POTS.fighter_target - (r.hp || 0));
		var mp_need = Math.max(0, CONFIG.POTS.fighter_target - (r.mp || 0));
		var hp_slot = locate_item(CONFIG.POTS.hp);
		if (hp_need > 20 && hp_slot !== -1) {
			var send_hp = Math.min(hp_need, Math.max(0, (character.items[hp_slot].q || 1) - 100));
			if (send_hp > 0) {
				try { await send_item(name, hp_slot, send_hp); } catch (error) {}
			}
		}
		var mp_slot = locate_item(CONFIG.POTS.mp);
		if (mp_need > 20 && mp_slot !== -1) {
			var send_mp = Math.min(mp_need, Math.max(0, (character.items[mp_slot].q || 1) - 100));
			if (send_mp > 0) {
				try { await send_item(name, mp_slot, send_mp); } catch (error) {}
			}
		}

		// Signal fighter and pause briefly for loot/gold handoff
		send_cm_safe(name, { task: "merchant_arrived" });
		await sleep(1800);

		STATE.last_serviced[name] = Date.now();
		if (STATE.roster[name]) {
			STATE.roster[name].mluck_ms = 60 * 60 * 1000;
			STATE.roster[name].hp = Math.max(STATE.roster[name].hp || 0, CONFIG.POTS.fighter_target);
			STATE.roster[name].mp = Math.max(STATE.roster[name].mp || 0, CONFIG.POTS.fighter_target);
			STATE.roster[name].esize = 20;
			STATE.roster[name].gold = CONFIG.GOLD.fighter_keep;
		}
	}
}

// --- Selling ---

function sellable_slot() {
	for (var i = 0; i < character.items.length; i++) {
		var item = character.items[i];
		if (!item || item.l || item.p || item.stat_type || (item.level || 0) > 0) continue;
		if (CONFIG.KEEP.merchant[item.name]) continue;
		if (CONFIG.UPGRADE.targets[item.name]) continue;
		if (CONFIG.SELL.indexOf(item.name) !== -1) return i;
	}
	return -1;
}

async function merchant_sell() {
	if (sellable_slot() === -1) return false;
	ensure_stand_closed();
	set_message("Sell");
	await smart_move("potions");
	for (var n = 0; n < 30; n++) {
		var slot = sellable_slot();
		if (slot === -1) break;
		await sell(slot, character.items[slot].q || 1);
	}
	return true;
}

// --- Exchange ---

function exchangeable_slot() {
	if (!CONFIG.EXCHANGE.enabled) return -1;
	for (var i = 0; i < character.items.length; i++) {
		var item = character.items[i];
		if (!item || item.l) continue;
		if (CONFIG.EXCHANGE.items.indexOf(item.name) === -1) continue;
		var def = G.items[item.name];
		if (!def || !def.e) continue;
		if ((item.q || 1) >= def.e) return i;
	}
	return -1;
}

async function merchant_exchange() {
	if (exchangeable_slot() === -1 || character.esize < 3) return false;
	ensure_stand_closed();
	set_message("Exchange");
	await smart_move("exchange");
	for (var n = 0; n < 10 && character.esize >= 3; n++) {
		var slot = exchangeable_slot();
		if (slot === -1) break;
		try {
			await exchange(slot);
		} catch (error) {
			break;
		}
	}
	return true;
}

// --- Upgrading ---

async function ensure_scroll(scroll_name) {
	var slot = locate_item(scroll_name);
	if (slot !== -1) return slot;
	if (character.gold < CONFIG.GOLD.upgrade_reserve) return -1;
	await smart_move("scrolls");
	await buy_with_gold(scroll_name, 10);
	return locate_item(scroll_name);
}

function find_upgrade_candidate() {
	if (!CONFIG.UPGRADE.enabled || character.gold < CONFIG.GOLD.upgrade_reserve) return -1;
	for (var i = 0; i < character.items.length; i++) {
		var item = character.items[i];
		if (!item || item.l || item.p) continue;
		var target_lvl = CONFIG.UPGRADE.targets[item.name];
		if (!target_lvl) continue;
		var lvl = item.level || 0;
		if (lvl >= target_lvl) continue;
		var grade = item_grade(item);
		if (grade < 0 || grade > CONFIG.UPGRADE.max_grade) continue;
		if (STATE.skip_upgrade[item.name + ":" + lvl]) continue;
		return i;
	}
	return -1;
}

async function merchant_upgrade() {
	if (find_upgrade_candidate() === -1) return false;
	ensure_stand_closed();
	set_message("Upgrade");
	for (var n = 0; n < 8; n++) {
		var slot = find_upgrade_candidate();
		if (slot === -1) break;
		var item = character.items[slot];
		var lvl = item.level || 0;
		var scroll_name = item_grade(item) === 0 ? "scroll0" : "scroll1";
		var scroll_slot = await ensure_scroll(scroll_name);
		if (scroll_slot === -1) break;

		await smart_move("upgrade");
		slot = find_upgrade_candidate();
		scroll_slot = locate_item(scroll_name);
		if (slot === -1 || scroll_slot === -1) break;
		item = character.items[slot];
		lvl = item.level || 0;

		var preview = await upgrade(slot, scroll_slot, null, true);
		if (!preview || preview.chance < CONFIG.UPGRADE.min_chance) {
			STATE.skip_upgrade[item.name + ":" + lvl] = true;
			continue;
		}
		await try_skill("massproduction");
		var res = await upgrade(slot, scroll_slot);
		note((res && res.success ? "Upgraded " : "Lost ") + item.name + " +" + (lvl + 1));
	}
	return true;
}

// --- Compounding ---

function compound_copies(name, level) {
	var slots = [];
	for (var i = 0; i < character.items.length; i++) {
		var item = character.items[i];
		if (!item || item.name !== name || item.l || item.p || item.stat_type) continue;
		if ((item.level || 0) !== level) continue;
		slots.push(i);
	}
	return slots;
}

function find_compound_group() {
	if (!CONFIG.COMPOUND.enabled || character.gold < CONFIG.GOLD.upgrade_reserve) return null;
	var seen = {};
	for (var i = 0; i < character.items.length; i++) {
		var item = character.items[i];
		if (!item || item.l || item.p || item.stat_type) continue;
		var lvl = item.level || 0;
		if (lvl >= CONFIG.COMPOUND.max_level) continue;
		var key = item.name + ":" + lvl;
		if (seen[key] || STATE.skip_compound[key]) continue;
		seen[key] = true;
		if (CONFIG.COMPOUND.blacklist.indexOf(item.name) !== -1) continue;
		var def = G.items[item.name];
		if (!def || !def.compound) continue;
		var grade = item_grade(item);
		if (grade < 0 || grade > CONFIG.COMPOUND.max_grade) continue;
		var copies = compound_copies(item.name, lvl);
		if (copies.length >= 3) return { name: item.name, level: lvl, grade: grade, slots: copies };
	}
	return null;
}

async function merchant_compound() {
	if (!find_compound_group()) return false;
	ensure_stand_closed();
	set_message("Compound");
	for (var n = 0; n < 8; n++) {
		var group = find_compound_group();
		if (!group) break;
		var scroll_name = group.grade === 0 ? "cscroll0" : "cscroll1";
		var scroll_slot = await ensure_scroll(scroll_name);
		if (scroll_slot === -1) break;

		await smart_move("compound");
		group = find_compound_group();
		scroll_slot = locate_item(scroll_name);
		if (!group || scroll_slot === -1) break;

		var preview = await compound(group.slots[0], group.slots[1], group.slots[2], scroll_slot, null, true);
		if (!preview || preview.chance < CONFIG.COMPOUND.min_chance) {
			STATE.skip_compound[group.name + ":" + group.level] = true;
			continue;
		}
		await try_skill("massproduction");
		var res = await compound(group.slots[0], group.slots[1], group.slots[2], scroll_slot);
		note((res && res.success ? "Compounded " : "Lost ") + group.name + " +" + (group.level + 1));
	}
	return true;
}

// --- Banking ---

function has_bankable_items() {
	for (var i = 0; i < character.items.length; i++) {
		var item = character.items[i];
		if (!item || item.l || CONFIG.KEEP.merchant[item.name]) continue;
		return true;
	}
	return false;
}

async function pull_bank_compoundables() {
	if (!CONFIG.COMPOUND.enabled || !CONFIG.COMPOUND.pull_from_bank || !character.bank) return;
	if (character.gold < CONFIG.GOLD.upgrade_reserve || character.esize < 4) return;

	var groups = {};
	for (var pack in character.bank) {
		if (pack === "gold" || !Array.isArray(character.bank[pack])) continue;
		if (typeof bank_packs !== "undefined" && bank_packs[pack] && bank_packs[pack][0] !== character.map) continue;
		var slots = character.bank[pack];
		for (var i = 0; i < slots.length; i++) {
			var item = slots[i];
			if (!item || item.l || item.p || item.stat_type) continue;
			var lvl = item.level || 0;
			if (lvl >= CONFIG.COMPOUND.max_level) continue;
			if (CONFIG.COMPOUND.blacklist.indexOf(item.name) !== -1) continue;
			var def = G.items[item.name];
			if (!def || !def.compound) continue;
			var grade = item_grade(item);
			if (grade < 0 || grade > CONFIG.COMPOUND.max_grade) continue;
			var key = item.name + ":" + lvl;
			if (STATE.skip_compound[key]) continue;
			if (!groups[key]) groups[key] = [];
			groups[key].push({ pack: pack, slot: i });
		}
	}

	for (var k in groups) {
		if (groups[k].length < 3) continue;
		for (var j = 0; j < 3; j++) {
			try { await bank_retrieve(groups[k][j].pack, groups[k][j].slot); } catch (error) { return; }
		}
		return; // Pull one triple per bank visit
	}
}

async function merchant_bank() {
	var excess_gold = character.gold - CONFIG.GOLD.merchant_keep;
	var can_store_items = has_bankable_items() && Date.now() >= STATE.bank_full_until;
	var should_bank = can_store_items || excess_gold > 500000;
	if (!should_bank || someone_in_bank()) return false;

	ensure_stand_closed();
	send_cm_safe(CONFIG.PARTY, { task: "bank", who: character.name });
	STATE.bank_holder = character.name;
	STATE.bank_holder_at = Date.now();

	try {
		set_message("Bank");
		await smart_move("bank");
		if (excess_gold > 100000) {
			try { await bank_deposit(excess_gold); } catch (error) {}
		}
		if (Date.now() >= STATE.bank_full_until) {
			for (var pass = 0; pass < 42; pass++) {
				var slot = -1;
				for (var i = 0; i < character.items.length; i++) {
					var item = character.items[i];
					if (!item || item.l || CONFIG.KEEP.merchant[item.name]) continue;
					slot = i;
					break;
				}
				if (slot === -1) break;
				try {
					await bank_store(slot);
				} catch (error) {
					if (error && error.reason === "bank_full") {
						STATE.bank_full_until = Date.now() + 10 * 60 * 1000;
						note("Bank full!");
					}
					break;
				}
			}
		}
		await pull_bank_compoundables();
	} catch (error) {
		note("bank: " + ((error && error.reason) || error));
	} finally {
		STATE.bank_holder = null;
		send_cm_safe(CONFIG.PARTY, { task: "bank-free", who: character.name });
	}
	return true;
}

// --- Town Stand Idle ---

async function merchant_stand_idle() {
	if (!near(CONFIG.TOWN, 80)) {
		ensure_stand_closed();
		set_message("Town");
		await go_to(CONFIG.TOWN, 60);
		return;
	}
	if (is_moving(character)) stop("move");
	if (!character.stand) {
		try { await open_stand(); } catch (error) {}
	}
	if (!is_on_cooldown("mluck") && character.mp >= 10) {
		for (var i = 0; i < CONFIG.PARTY.length; i++) {
			var person = CONFIG.PARTY[i] === character.name ? character : get_player(CONFIG.PARTY[i]);
			if (!person || person.rip || !is_in_range(person, "mluck")) continue;
			if (person.s && person.s.mluck && person.s.mluck.ms > 30 * 60 * 1000) continue;
			try {
				await use_skill("mluck", person);
				break;
			} catch (error) {}
		}
	}
	set_message("Stand");
}

// --- Main Merchant Tick ---

async function merchant_tick() {
	if (await handle_death()) return;
	await recover();
	auto_start_party();
	merchant_ping_fighters();

	// 1. Town maintenance first if bags are getting tight or items are ready to process
	if (await merchant_restock_pots()) return;
	if (await merchant_sell()) return;
	if (await merchant_exchange()) return;
	if (await merchant_upgrade()) return;
	if (await merchant_compound()) return;

	// 2. Service fighters (deliver pots, buff mluck, pick up loot/gold)
	var needy = CONFIG.MERCHANT_TRIPS ? fighters_needing_service() : [];
	if (needy.length > 0 && character.esize >= 6) {
		await service_fighters(needy);
		return;
	}

	// 3. Bank leftover loot/gold (and pull compound triples from bank)
	if (await merchant_bank()) return;

	// 4. Otherwise sit in town with stand open
	await merchant_stand_idle();
}
