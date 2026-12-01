// CODE slot: "auto_main" (slot 26)
// Helper slots:
//   21: "auto_config"
//   22: "auto_lib"
//   23: "auto_events"
//   24: "auto_combat"
//   25: "auto_merchant"
// Run "auto_main" on all 4 characters.

if (typeof code_settings !== "undefined") {
	code_settings.log_cm = false;
	code_settings.log_smart_move = false;
	code_settings.show_smart_move_text = false;
}

load_code("auto_config");
load_code("auto_lib");
load_code("auto_events");
load_code("auto_combat");
load_code("auto_merchant");

register_cm_handlers();
register_event_handlers();

var _tick_busy = false;
var _root = typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this);
if (_root._al_loop) clearInterval(_root._al_loop);

_root._al_loop = setInterval(function () {
	if (_tick_busy) return;
	_tick_busy = true;
	var run = is_merchant() ? merchant_tick() : fighter_tick();
	run.catch(function (error) {
		note("tick: " + ((error && (error.reason || error.message)) || error));
	}).then(function () {
		_tick_busy = false;
	});
}, 200);
