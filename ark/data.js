// TITAN ARK: the fixed tables of the game. Add a region, creature or item here.

export const MINUTE = 60_000;

export const RES = {
  wood: { icon: '🪵', name: 'خشب', ar: ['خشب'] },
  stone: { icon: '🪨', name: 'حجر', ar: ['حجر'] },
  iron: { icon: '⛓️', name: 'حديد', ar: ['حديد'] },
  fiber: { icon: '🌿', name: 'ألياف', ar: ['الياف'] },
  food: { icon: '🫐', name: 'طعام', ar: ['طعام'] },
  meat: { icon: '🍖', name: 'لحم', ar: ['لحم'] },
  rare: { icon: '💎', name: 'موارد نادرة', ar: ['نادر', 'نادره'] }
};

export const REGIONS = {
  forest: { icon: '🌲', name: 'الغابة', ar: 'الغابه', level: 1, energy: 10, risk: 20, dmg: [5, 15], xp: 20,
    loot: { wood: [8, 16], fiber: [4, 10], food: [3, 8] }, rare: 3,
    dinos: ['raptor', 'triceratops', 'stegosaurus'] },
  beach: { icon: '🏖️', name: 'الشاطئ', ar: 'الشاطي', level: 1, energy: 8, risk: 10, dmg: [3, 10], xp: 15,
    loot: { stone: [4, 10], food: [5, 10], meat: [2, 5], wood: [3, 7] }, rare: 2,
    dinos: ['pteranodon', 'stegosaurus', 'brontosaurus'] },
  mountain: { icon: '⛰️', name: 'الجبال', ar: 'الجبال', level: 3, energy: 14, risk: 30, dmg: [10, 22], xp: 35,
    loot: { stone: [10, 20], iron: [3, 9], meat: [1, 4] }, rare: 8,
    dinos: ['pteranodon', 'ankylosaurus', 'raptor'] },
  swamp: { icon: '🐊', name: 'المستنقعات', ar: 'المستنقعات', level: 5, energy: 16, risk: 40, dmg: [12, 28], xp: 45,
    loot: { fiber: [10, 18], meat: [4, 10], wood: [5, 10] }, rare: 10,
    dinos: ['spinosaurus', 'brontosaurus', 'ankylosaurus'] },
  cave: { icon: '🕳️', name: 'الكهوف', ar: 'الكهوف', level: 7, energy: 18, risk: 45, dmg: [15, 35], xp: 60,
    loot: { iron: [8, 16], stone: [8, 16] }, rare: 30,
    dinos: ['ankylosaurus', 'raptor', 'spinosaurus'] },
  danger: { icon: '🌋', name: 'المنطقة الخطيرة', ar: 'الخطيره', level: 10, energy: 25, risk: 60, dmg: [25, 55], xp: 100,
    loot: { iron: [10, 20], meat: [8, 16], fiber: [6, 12] }, rare: 50,
    dinos: ['trex', 'spinosaurus', 'trex'] }
};

// gather: what this creature brings in when it works or joins an exploration
export const SPECIES = {
  raptor: { icon: '🦖', name: 'Raptor', ar: 'رابتور', diet: 'meat', power: 12, speed: 18, hp: 60, tame: 1,
    gather: ['meat'], skill: 'هجمة مزدوجة', mult: 1.6, trait: 'سريع: كينقص وقت الانتظار فالاستكشاف' },
  triceratops: { icon: '🦏', name: 'Triceratops', ar: 'ترايسيراتوبس', diet: 'food', power: 14, speed: 8, hp: 110, tame: 1,
    gather: ['food', 'wood'], skill: 'نطحة الدرع', mult: 1.5, trait: 'جامع ممتاز للخشب والطعام' },
  stegosaurus: { icon: '🦕', name: 'Stegosaurus', ar: 'ستيغوسور', diet: 'food', power: 13, speed: 7, hp: 100, tame: 1,
    gather: ['fiber', 'food'], skill: 'ذيل الأشواك', mult: 1.5, trait: 'جامع الألياف' },
  pteranodon: { icon: '🦅', name: 'Pteranodon', ar: 'بتيرانودون', diet: 'meat', power: 9, speed: 24, hp: 50, tame: 1.1,
    gather: ['fiber', 'rare'], skill: 'انقضاض جوي', mult: 1.7, trait: 'كيطير: نص طاقة الاستكشاف' },
  ankylosaurus: { icon: '🐢', name: 'Ankylosaurus', ar: 'انكيلوسور', diet: 'food', power: 15, speed: 6, hp: 130, tame: 1.3,
    gather: ['stone', 'iron'], skill: 'مطرقة الذيل', mult: 1.6, trait: 'جامع الحجر والحديد وكيقلل الجروح' },
  brontosaurus: { icon: '🦕', name: 'Brontosaurus', ar: 'برونتوسور', diet: 'food', power: 18, speed: 4, hp: 200, tame: 1.5,
    gather: ['food', 'wood', 'fiber'], skill: 'زلزال الأقدام', mult: 1.5, trait: 'عملاق: كيجيب كميات كبيرة' },
  spinosaurus: { icon: '🐉', name: 'Spinosaurus', ar: 'سبينوسور', diet: 'meat', power: 24, speed: 12, hp: 150, tame: 1.8,
    gather: ['meat', 'rare'], skill: 'عضة المستنقع', mult: 1.8, trait: 'صياد قوي' },
  trex: { icon: '🦖', name: 'T-Rex', ar: 'تيركس', diet: 'meat', power: 30, speed: 11, hp: 180, tame: 2.2,
    gather: ['meat', 'iron'], skill: 'زئير الملك', mult: 2, trait: 'أقوى مفترس فالجزيرة' }
};

// level: the player level that unlocks it. once: a permanent item, otherwise it can be crafted again
export const ITEMS = {
  axe: { icon: '🪓', name: 'فأس', level: 1, once: true, cost: { wood: 15, stone: 10 }, use: '+50% خشب' },
  pickaxe: { icon: '⛏️', name: 'معول', level: 1, once: true, cost: { wood: 15, stone: 12 }, use: '+50% حجر وحديد' },
  sickle: { icon: '🌾', name: 'منجل', level: 2, once: true, cost: { wood: 10, stone: 8 }, use: '+50% ألياف' },
  spear: { icon: '🗡️', name: 'رمح', level: 2, once: true, attack: 6, cost: { wood: 20, stone: 8 }, use: '+6 هجوم' },
  armor: { icon: '🛡️', name: 'درع', level: 3, once: true, defense: 10, cost: { fiber: 30, iron: 5 }, use: '+10 دفاع' },
  bow: { icon: '🏹', name: 'قوس', level: 4, once: true, attack: 11, cost: { wood: 35, fiber: 25 }, use: '+11 هجوم' },
  saddle: { icon: '🪢', name: 'سرج', level: 3, once: true, cost: { fiber: 25, wood: 10 }, use: 'باش تركب على الديناصورات' },
  sword: { icon: '⚔️', name: 'سيف حديدي', level: 6, once: true, attack: 20, cost: { iron: 30, wood: 20 }, use: '+20 هجوم' },
  titan: { icon: '🔱', name: 'نصل التيتان', level: 12, once: true, attack: 35, cost: { iron: 80, rare: 15 }, use: '+35 هجوم' },
  trap: { icon: '🪤', name: 'فخ', level: 1, cost: { wood: 8, fiber: 6 }, use: 'كيسرع الترويض (كيتستعمل مرة)' },
  medkit: { icon: '🧪', name: 'دواء', level: 1, cost: { fiber: 8, food: 5 }, use: '.ark heal = +60 حياة' }
};

export const HOMES = [
  null,
  { key: 'house', icon: '🏠', name: 'منزل صغير', level: 1, defense: 20, capacity: 200, cost: { wood: 40, stone: 25 } },
  { key: 'medium', icon: '🏘️', name: 'قاعدة متوسطة', level: 5, defense: 60, capacity: 600, cost: { wood: 150, stone: 120, iron: 30 } },
  { key: 'castle', icon: '🏰', name: 'قلعة كبيرة', level: 10, defense: 150, capacity: 2000, cost: { wood: 500, stone: 500, iron: 150, rare: 10 } }
];

// Additions to a home; each level costs the base cost times the new level
export const PARTS = {
  storage: { icon: '📦', name: 'مخزن', max: 5, cost: { wood: 30, stone: 15 }, use: '+200 سعة لكل مستوى' },
  walls: { icon: '🧱', name: 'سور دفاعي', max: 5, cost: { stone: 40, wood: 15 }, use: '+25 دفاع لكل مستوى' },
  stable: { icon: '🛖', name: 'حظيرة الديناصورات', max: 5, cost: { wood: 35, fiber: 20 }, use: '+2 أماكن للديناصورات لكل مستوى' }
};

export const SKILLS = {
  combat: { icon: '⚔️', name: 'القتال', use: '+3 هجوم' },
  defense: { icon: '🛡️', name: 'الدفاع', use: '+3 دفاع' },
  gather: { icon: '🧺', name: 'الجمع', use: '+10% موارد' },
  taming: { icon: '🤝', name: 'الترويض', use: '+4% تقدم' },
  stamina: { icon: '⚡', name: 'التحمل', use: '+15 طاقة قصوى' }
};
export const SKILL_MAX = 10;

export const MISSIONS = {
  daily: [
    { id: 'explore', text: 'استكشف 5 مرات', goal: 5, xp: 80, loot: { wood: 20, stone: 15 } },
    { id: 'gather', text: 'جمع 80 من الموارد', goal: 80, xp: 60, loot: { fiber: 15, food: 10 } },
    { id: 'feed', text: 'أكّل ديناصور ولا كل مرتين', goal: 2, xp: 40, loot: { meat: 8 } }
  ],
  weekly: [
    { id: 'explore', text: 'استكشف 40 مرة', goal: 40, xp: 500, loot: { iron: 30, rare: 3 } },
    { id: 'tame', text: 'روّض ديناصورين', goal: 2, xp: 400, loot: { meat: 30, food: 30 } },
    { id: 'war', text: 'شارك فحرب', goal: 1, xp: 300, loot: { iron: 20, rare: 2 } }
  ]
};

export const ACHIEVEMENTS = [
  { id: 'first', icon: '👣', name: 'أول خطوة', xp: 20, test: p => p.stats.explore >= 1 },
  { id: 'explorer', icon: '🧭', name: 'مستكشف الجزيرة', xp: 200, test: p => p.stats.explore >= 50 },
  { id: 'tamer', icon: '🤝', name: 'أول ترويض', xp: 100, test: p => p.stats.tame >= 1 },
  { id: 'master', icon: '🦖', name: 'سيد الديناصورات', xp: 500, test: p => p.stats.tame >= 8 },
  { id: 'rex', icon: '👑', name: 'مروّض التيركس', xp: 600, test: p => p.dinos.some(d => d.species === 'trex') },
  { id: 'builder', icon: '🏗️', name: 'البنّاء', xp: 60, test: p => p.base.home >= 1 },
  { id: 'castle', icon: '🏰', name: 'سيد القلعة', xp: 800, test: p => p.base.home >= 3 },
  { id: 'fighter', icon: '⚔️', name: 'محارب', xp: 100, test: p => p.stats.wars >= 1 },
  { id: 'victor', icon: '🏆', name: 'المنتصر', xp: 400, test: p => p.stats.warWins >= 5 },
  { id: 'veteran', icon: '🎖️', name: 'المستوى 10', xp: 300, test: p => p.level >= 10 }
];
