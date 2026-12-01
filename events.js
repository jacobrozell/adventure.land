// CODE slot: "events"
// Live world events & joinable arena events via parent.S and game.on("event").

function event_config(name) {
	for (var i = 0; i < CONFIG.EVENTS.length; i++) {
		if (CONFIG.EVENTS[i].name === name) return CONFIG.EVENTS[i];
	}
	return null;
}

function register_event_handlers() {
	if (STATE.event_bound) return;
	STATE.event_bound = true;

	game.on("event", function (data) {
		var name = data && (data.name || data.event);
		var cfg = event_config(name);
		if (!cfg || !cfg.enabled) return;
		STATE.event_hint = name;
		STATE.event_hint_until = Date.now() + 90000;
		note("Event: " + name);
		if (is_leader()) send_cm_safe(CONFIG.FIGHTERS, { task: "event", name: name });
	});
}

function live_event() {
	var S = server.status || {};
	for (var i = 0; i < CONFIG.EVENTS.length; i++) {
		var cfg = CONFIG.EVENTS[i];
		if (!cfg.enabled) continue;
		var s = S[cfg.name];
		if (s && s.live !== false) return { name: cfg.name, cfg: cfg, state: s };
	}
	if (STATE.event_hint && Date.now() < STATE.event_hint_until) {
		var hcfg = event_config(STATE.event_hint);
		if (hcfg && hcfg.enabled) return { name: hcfg.name, cfg: hcfg, state: S[hcfg.name] || null };
	}
	return null;
}

function on_event_map(name) {
	if (character.map === name) return true;
	var def = G.events && G.events[name];
	return !!(def && def.maps && def.maps.indexOf(character.map) !== -1);
}

async function travel_to_event(ev) {
	if (!ev) return false;
	if (ev.cfg.join) {
		if (on_event_map(ev.name)) return false;
		set_message(ev.name);
		if (is_moving(character) || Date.now() < STATE.next_event_join) return true;
		STATE.next_event_join = Date.now() + 8000;
		try {
			await join(ev.name);
		} catch (error) {
			note("join " + ev.name + ": " + ((error && error.reason) || error));
			if (STATE.event_hint === ev.name) STATE.event_hint = null;
		}
		return true;
	}

	if (ev.state && ev.state.map && ev.state.x !== undefined) {
		var dest = { map: ev.state.map, x: ev.state.x, y: ev.state.y };
		if (character.map !== dest.map || distance(character, dest) > 250) {
			set_message(ev.name);
			await go_to(dest, 150);
			return true;
		}
	}
	return false;
}

async function leave_finished_event() {
	var map_def = G.maps && G.maps[character.map];
	if (!map_def || !map_def.event) return false;
	if (live_event()) return false;
	if (get_nearest_monster({ path_check: true })) return false;
	set_message("Exit event");
	await go_to("main");
	return true;
}
