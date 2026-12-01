// CODE slot: "config"
// Central settings for party, farming, merchant, upgrading, compounding, and events.

var CONFIG = {
	PARTY: ["Magra", "Draxious", "Sacerdos", "Athelos"],
	FIGHTERS: ["Magra", "Draxious", "Sacerdos"],
	LEADER: "Draxious",
	HEALER: "Sacerdos",
	MERCHANT: "Athelos",
	// Merchant walks to fighters with pots. Off: Athelos (1.6k HP) dies at farm spots.
	MERCHANT_TRIPS: false,
	ROOT: "Magra",
	MAIN_SLOT: "auto_main",
	AUTO_START: true,

	TOWN: { x: -75, y: 18, map: "main" },

	// Low-damage, non-social mobs on main. Steps down after 2 party deaths in 5 minutes.
	FARM_LADDER: ["scorpion", "spider", "crabx"],

	HUNT: {
		enabled: true,
		// Daisy hunts are only fought when the mob is on this list; otherwise the party farms the ladder.
		allow: [
			"scorpion", "spider", "crabx", "crab", "tortoise", "squigtoad", "squig",
			"goo", "bee", "snake", "poisio", "croc", "armadillo"
		],
		max_attack: 150,
		max_hp: 120000,
		max_evasion: 75,
		max_dreturn: 50,
		blacklist: [
			"frog", "porcupine", "mvampire", "phoenix", "jr", "greenjr",
			"franky", "icegolem", "crabxx", "snowman",
			"grinch", "booboo", "stompy", "skeletor",
			"dknight2", "bscorpion"
		]
	},

	POTS: {
		hp: "hpot1",
		mp: "mpot1",
		fighter_target: 1500,
		fighter_low: 500,
		fighter_critical: 150,
		merchant_stock: 2500,
		merchant_min: 600
	},

	GOLD: {
		fighter_keep: 150000,
		merchant_keep: 2000000,
		upgrade_reserve: 500000
	},

	COMBAT: {
		retreat_hp_ratio: 0.40,
		warrior_retreat_hp_ratio: 0.25,
		// Leader only pulls a new mob when the healer is alive and this close.
		regroup_radius: 300,
		// Never pull a mob standing this close to one of these.
		danger: ["bigbird", "boar", "mole", "wolf", "wolfie", "stompy", "porcupine"],
		danger_radius: 220,
		priest_heal_ratio: 0.82,
		priest_party_heal_ratio: 0.60,
		priest_absorb_ratio: 0.40,
		allow_aoe: false
	},

	KEEP: {
		fighter: {
			hpot0: true, hpot1: true, mpot0: true, mpot1: true,
			tracker: true, computer: true, supercomputer: true,
			essenceoflife: true, poison: true, elixirluck: true,
			stand0: true, monstertoken: true
		},
		merchant: {
			hpot1: true, mpot1: true, stand0: true,
			tracker: true, computer: true, supercomputer: true,
			scroll0: true, scroll1: true, cscroll0: true, cscroll1: true,
			vitscroll: true, strscroll: true, dexscroll: true, intscroll: true,
			offering: true, offeringp: true, marketparcel: true
		}
	},

	// Level-0, unlocked, un-scrolled, non-shiny drops to vendor
	SELL: [
		"wcap", "helmet", "gloves", "pants", "coat",
		"blade", "claw", "staff", "bow", "wshield", "wand",
		"ecape", "eslippers", "epyjamas", "eears",
		"carrotsword", "bataxe", "quiver", "wshoes", "slimestaff"
	],

	EXCHANGE: {
		enabled: true,
		items: [
			"gem0", "gem1", "armorbox", "weaponbox", "seashell",
			"candy0", "candy1", "mistletoe", "ornament",
			"greenenvelope", "redenvelope", "5bucks", "goldenegg"
		]
	},

	// Whitelist items to auto-upgrade: { item_name: target_level }
	// Example: { staff: 7, bow: 7, blade: 7, coat: 6 }
	UPGRADE: {
		enabled: true,
		max_grade: 1,
		min_chance: 0.70,
		targets: {}
	},

	// Safe auto-compound for grade 0-1 accessories/books
	COMPOUND: {
		enabled: true,
		max_level: 2,
		max_grade: 1,
		min_chance: 0.75,
		pull_from_bank: true,
		blacklist: []
	},

	// Priority-ordered live events (checked via parent.S)
	EVENTS: [
		{ name: "goobrawl", enabled: true, join: true, any_mob: true },
		// Snowman is immune (1 dmg/hit) and sits among aggressive arctic bees in winterland.
		{ name: "snowman", enabled: false, join: false },
		{ name: "pinkgoo", enabled: false, join: false },
		{ name: "wabbit", enabled: false, join: false },
		{ name: "crabxx", enabled: false, join: false },
		{ name: "franky", enabled: false, join: true },
		{ name: "icegolem", enabled: false, join: true },
		{ name: "mrpumpkin", enabled: false, join: false },
		{ name: "mrgreen", enabled: false, join: false }
	]
};
