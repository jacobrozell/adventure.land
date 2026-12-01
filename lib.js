// CODE slot: "lib"
// Shared state, movement, recovery, party/CM protocol, and death backoff.

var STATE = {
	cm_bound: false,
	event_bound: false,
	focus: { id: null, map: null, x: 0, y: 0, at: 0, last_sent: "", last_sent_at: 0 },
	hunt: { phase: "farm", id: null, map: null, x: 0, y: 0, last_sent: "", last_sent_at: 0 },
	roster: {},
	last_serviced: {},
	bank_full_until: 0,
	deaths: {},
	avoided: {},
	bank_holder: null,
	bank_holder_at: 0,
	merchant_seen_at: 0,
	merchant_arrived_at: 0,
	event_hint: null,
	event_hint_until: 0,
	last_log: 0,
	last_dest: "",
	last_dest_at: 0,
	reported_death: false,
	next_respawn: 0,
	next_supply: 0,
	next_daisy: 0,
	next_invite: 0,
	next_autostart: 0,
	next_status_cm: 0,
	next_merchant_ping: 0,
	next_event_join: 0,
	skip_compound: {},
	skip_upgrade: {},
	skip_entities: {},
	target_watch: { id: null, hp: 0, since: 0 },
	attempt: "squigtoad"
};

function note(message) {
	if (Date.now() - STATE.last_log < 3000) return;
	STATE.last_log = Date.now();
	game_log(message);
}

function party_has(name) {
	return CONFIG.PARTY.indexOf(name) !== -1;
}

function is_fighter(name) {
	return CONFIG.FIGHTERS.indexOf(name) !== -1;
}

function is_leader() {
	return character.name === CONFIG.LEADER;
}

function is_merchant() {
	return character.ctype === "merchant" || character.name === CONFIG.MERCHANT;
}

function near(dest, radius) {
	radius = radius || 50;
	if (!dest || dest.x === undefined) return false;
	if (dest.map && dest.map !== character.map) return false;
	return Math.hypot(character.x - dest.x, character.y - dest.y) <= radius;
}

async function go_to(dest, radius) {
	if (!dest || is_moving(character) || near(dest, radius)) return;
	var key = typeof dest === "string"
		? dest
		: (dest.map || character.map) + ":" + Math.round(dest.x) + "," + Math.round(dest.y);
	if (key === STATE.last_dest && Date.now() - STATE.last_dest_at < 6000) return;
	STATE.last_dest = key;
	STATE.last_dest_at = Date.now();
	try {
		if (dest && dest.x !== undefined && (!dest.map || dest.map === character.map)) {
			await xmove(dest.x, dest.y);
		} else {
			await smart_move(dest);
		}
	} catch (error) {
		var reason = (error && (error.reason || error.message)) || error;
		if (reason !== "interrupted") note("move: " + reason);
	}
}

function send_cm_safe(to, payload) {
	return send_cm(to, payload).catch(function () {});
}

async function try_skill(name, target, extra) {
	var def = G.skills[name];
	if (!def || is_on_cooldown(name)) return false;
	if (def.level && character.level < def.level) return false;
	if (def.mp && character.mp < def.mp) return false;
	if (target && !Array.isArray(target) && typeof target === "object") {
		if (def.monsters === false && target.type === "monster") return false;
		if (def.target === "player" && target.type !== "character") return false;
		if (!is_in_range(target, name)) return false;
	}
	try {
		await use_skill(name, target, extra);
		return true;
	} catch (error) {
		return false;
	}
}

async function recover() {
	if (is_on_cooldown("use_hp")) return;
	var hp_ratio = character.hp / character.max_hp;
	var mp_ratio = character.mp / character.max_mp;
	var has_hp_pot = quantity(CONFIG.POTS.hp) > 0 || quantity("hpot0") > 0;
	var has_mp_pot = quantity(CONFIG.POTS.mp) > 0 || quantity("mpot0") > 0;
	var skill = null;
	if (hp_ratio < 0.50) skill = has_hp_pot ? "use_hp" : "regen_hp";
	else if (mp_ratio < 0.25) skill = has_mp_pot ? "use_mp" : "regen_mp";
	else if (hp_ratio < 0.80) skill = has_hp_pot ? "use_hp" : "regen_hp";
	else if (mp_ratio < 0.75) skill = has_mp_pot ? "use_mp" : "regen_mp";
	if (!skill) return;
	try {
		await use_skill(skill);
	} catch (error) {}
}

function on_party_invite(name) {
	if (party_has(name)) accept_party_invite(name);
}

function on_party_request(name) {
	if (party_has(name)) accept_party_request(name);
}

function ensure_party() {
	if (!is_leader() || Date.now() < STATE.next_invite) return;
	STATE.next_invite = Date.now() + 45000;
	var party = get_party() || {};
	for (var i = 0; i < CONFIG.PARTY.length; i++) {
		var name = CONFIG.PARTY[i];
		if (name === character.name || party[name]) continue;
		send_party_invite(name).catch(function () {});
	}
}

function auto_start_party() {
	if (!CONFIG.AUTO_START || character.name !== CONFIG.ROOT) return;
	if (Date.now() < STATE.next_autostart) return;
	STATE.next_autostart = Date.now() + 60000;
	var active = get_active_characters() || {};
	for (var i = 0; i < CONFIG.PARTY.length; i++) {
		var name = CONFIG.PARTY[i];
		if (name === character.name || active[name]) continue;
		start_character(name, CONFIG.MAIN_SLOT).catch(function () {});
	}
}

function our_realm() {
	return server.region + " " + server.id;
}

function same_realm(sn) {
	if (!sn) return true;
	return sn === our_realm() || sn === server.region + server.id;
}

function hunt_too_hard(id) {
	if (!id || CONFIG.HUNT.blacklist.indexOf(id) !== -1) return true;
	if (CONFIG.HUNT.allow && CONFIG.HUNT.allow.indexOf(id) === -1) return true;
	var def = G.monsters && G.monsters[id];
	if (!def) return true;
	if ((def.attack || 0) > CONFIG.HUNT.max_attack) return true;
	if ((def.hp || 0) > CONFIG.HUNT.max_hp) return true;
	if ((def.evasion || 0) > (CONFIG.HUNT.max_evasion || 75)) return true;
	if ((def.dreturn || 0) > (CONFIG.HUNT.max_dreturn || 50)) return true;
	if (def.immune) return true;
	return false;
}

function farm_blocked(id) {
	return !!(id && STATE.avoided[id] && Date.now() < STATE.avoided[id]);
}

function fight_hunt_id() {
	if (!CONFIG.HUNT.enabled) return null;
	if (is_leader()) {
		var hunt = character.s && character.s.monsterhunt;
		if (!hunt || hunt.c === 0 || !same_realm(hunt.sn) || hunt_too_hard(hunt.id) || farm_blocked(hunt.id)) return null;
		return hunt.id;
	}
	if (STATE.hunt.phase !== "fight" || !STATE.hunt.id || farm_blocked(STATE.hunt.id)) return null;
	return STATE.hunt.id;
}

function chosen_farm() {
	var hunted = fight_hunt_id();
	if (hunted) return hunted;
	for (var i = 0; i < CONFIG.FARM_LADDER.length; i++) {
		if (!farm_blocked(CONFIG.FARM_LADDER[i])) return CONFIG.FARM_LADDER[i];
	}
	return CONFIG.FARM_LADDER[CONFIG.FARM_LADDER.length - 1] || "goo";
}

function record_death(name, farm) {
	if (!is_fighter(name)) return;
	var now = Date.now();
	STATE.deaths[name] = { at: now, farm: farm || chosen_farm() };
	var blamed = STATE.deaths[name].farm;
	var recent = 0;
	for (var i = 0; i < CONFIG.FIGHTERS.length; i++) {
		var row = STATE.deaths[CONFIG.FIGHTERS[i]];
		if (row && row.farm === blamed && now - row.at < 300000) recent++;
	}
	if (recent < 2) return;
	STATE.avoided[blamed] = now + 1800000;
	STATE.deaths = {};
	STATE.focus.id = null;
	note("Backing off from " + blamed);
}

async function handle_death() {
	if (!character.rip) return false;
	if (!STATE.reported_death) {
		STATE.reported_death = true;
		if (is_fighter(character.name)) {
			record_death(character.name, STATE.attempt);
			send_cm_safe(CONFIG.FIGHTERS, { task: "down", who: character.name, farm: STATE.attempt });
		}
	}
	set_message("Dead");
	if (Date.now() < STATE.next_respawn) return true;
	STATE.next_respawn = Date.now() + 12000;
	try {
		await respawn();
		STATE.reported_death = false;
		STATE.focus.id = null;
	} catch (error) {
		var reason = String((error && (error.reason || error.message)) || error);
		if (reason.indexOf("yet") === -1 && reason !== "not_ready") note("respawn: " + reason);
	}
	return true;
}

function someone_in_bank() {
	return !!(STATE.bank_holder && STATE.bank_holder !== character.name && Date.now() - STATE.bank_holder_at < 180000);
}

function register_cm_handlers() {
	if (STATE.cm_bound) return;
	STATE.cm_bound = true;

	character.on("cm", function (data) {
		if (!data || !party_has(data.name)) return;
		var msg = data.message || {};

		if (msg.task === "focus" && msg.id) {
			STATE.focus.id = msg.id;
			STATE.focus.map = msg.map || null;
			STATE.focus.x = msg.x || 0;
			STATE.focus.y = msg.y || 0;
			STATE.focus.at = Date.now();
		} else if (msg.task === "hunt" && data.name === CONFIG.LEADER) {
			STATE.hunt.phase = msg.phase || "farm";
			STATE.hunt.id = msg.id || null;
			STATE.hunt.map = msg.map || null;
			STATE.hunt.x = msg.x || 0;
			STATE.hunt.y = msg.y || 0;
			STATE.hunt.at = Date.now();
			if (STATE.hunt.phase !== "fight") STATE.focus.id = null;
		} else if (msg.task === "down" && msg.who === data.name) {
			record_death(msg.who, msg.farm);
		} else if (msg.task === "bank" && msg.who === data.name) {
			STATE.bank_holder = msg.who;
			STATE.bank_holder_at = Date.now();
		} else if (msg.task === "bank-free" && msg.who === data.name && STATE.bank_holder === msg.who) {
			STATE.bank_holder = null;
		} else if (msg.task === "status" && is_fighter(data.name)) {
			STATE.roster[data.name] = {
				map: msg.map,
				x: msg.x,
				y: msg.y,
				hp: msg.hp,
				mp: msg.mp,
				esize: msg.esize,
				gold: msg.gold,
				mluck_ms: msg.mluck_ms || 0,
				at: Date.now()
			};
		} else if (msg.task === "merchant_ping" && data.name === CONFIG.MERCHANT) {
			STATE.merchant_seen_at = Date.now();
		} else if (msg.task === "merchant_arrived" && data.name === CONFIG.MERCHANT) {
			STATE.merchant_seen_at = Date.now();
			STATE.merchant_arrived_at = Date.now();
		} else if (msg.task === "event" && msg.name) {
			STATE.event_hint = msg.name;
			STATE.event_hint_until = Date.now() + 90000;
		}
	});
}
