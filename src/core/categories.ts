import type { CategoryDef } from './types';

export const CATEGORIES: CategoryDef[] = [
  // 11 expense categories
  { id: 'food', name: '餐饮美食', direction: 'expense', color: '#f97316', icon: 'Utensils' },
  { id: 'grocery', name: '超市生鲜', direction: 'expense', color: '#10b981', icon: 'ShoppingBasket' },
  { id: 'transport', name: '交通出行', direction: 'expense', color: '#0ea5e9', icon: 'TrainFront' },
  { id: 'shopping', name: '日用百货', direction: 'expense', color: '#8b5cf6', icon: 'ShoppingBag' },
  { id: 'housing', name: '住房通讯', direction: 'expense', color: '#6366f1', icon: 'Home' },
  { id: 'medical', name: '医疗健康', direction: 'expense', color: '#ef4444', icon: 'HeartPulse' },
  { id: 'entertainment', name: '文化娱乐', direction: 'expense', color: '#ec4899', icon: 'Gamepad2' },
  { id: 'apparel', name: '服饰美容', direction: 'expense', color: '#d946ef', icon: 'Shirt' },
  { id: 'digital', name: '数码家居', direction: 'expense', color: '#3b82f6', icon: 'Laptop' },
  { id: 'social', name: '社交红包', direction: 'expense', color: '#f59e0b', icon: 'Gift' },
  { id: 'other_expense', name: '其他支出', direction: 'both', color: '#64748b', icon: 'MoreHorizontal' },

  // 4 income categories
  { id: 'salary', name: '工资薪酬', direction: 'income', color: '#059669', icon: 'Briefcase' },
  { id: 'reimburse', name: '报销补贴', direction: 'income', color: '#14b8a6', icon: 'Receipt' },
  { id: 'interest', name: '利息理财', direction: 'income', color: '#0284c7', icon: 'TrendingUp' },
  { id: 'other_income', name: '其他收入', direction: 'income', color: '#65a30d', icon: 'Wallet' },
];

export const CATEGORY_MAP: Record<string, CategoryDef> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c])
);

export const CATEGORY_ICON_NAMES = [
  'Utensils',
  'Coffee',
  'Beer',
  'Apple',
  'ShoppingBasket',
  'TrainFront',
  'Car',
  'Plane',
  'Bike',
  'ShoppingBag',
  'Home',
  'Sofa',
  'Wrench',
  'HeartPulse',
  'Gamepad2',
  'Film',
  'Music',
  'BookOpen',
  'GraduationCap',
  'Dumbbell',
  'PawPrint',
  'Baby',
  'Shirt',
  'Sparkles',
  'Scissors',
  'Laptop',
  'Smartphone',
  'Gift',
  'HeartHandshake',
  'Shield',
  'Briefcase',
  'Receipt',
  'TrendingUp',
  'PiggyBank',
  'Wallet',
  'MoreHorizontal',
] as const;

export const CATEGORY_COLOR_PALETTE = [
  '#f97316',
  '#d97706',
  '#10b981',
  '#059669',
  '#0ea5e9',
  '#2563eb',
  '#6366f1',
  '#8b5cf6',
  '#d946ef',
  '#ec4899',
  '#ef4444',
  '#64748b',
] as const;

const ICON_MATCHERS: readonly {
  pattern: RegExp;
  icon: string;
  color: string;
}[] = [
  { pattern: /咖啡|奶茶|茶饮|星巴克|瑞幸|饮品|果汁/, icon: 'Coffee', color: '#d97706' },
  { pattern: /酒|酒吧|精酿|夜宵|烧烤|串/, icon: 'Beer', color: '#ea580c' },
  { pattern: /水果|生鲜|零食|买菜|超市|甜品/, icon: 'Apple', color: '#10b981' },
  { pattern: /车|打车|加油|停车|保养|洗车|高速|代驾/, icon: 'Car', color: '#0284c7' },
  { pattern: /旅行|旅游|机票|酒店|民宿|度假|签证|高铁|景区/, icon: 'Plane', color: '#0ea5e9' },
  { pattern: /健身|私教|瑜伽|游泳|撸铁|球|体育/, icon: 'Dumbbell', color: '#059669' },
  { pattern: /运动|骑行|跑步|户外|露营|徒步|自行车/, icon: 'Bike', color: '#16a34a' },
  { pattern: /宠物|猫|狗|猫粮|狗粮|兽医|猫砂|水族/, icon: 'PawPrint', color: '#f59e0b' },
  { pattern: /母婴|宝宝|育儿|奶粉|玩具|童|亲子/, icon: 'Baby', color: '#ec4899' },
  { pattern: /学习|教育|课程|培训|考试|学费|考研|辅导/, icon: 'GraduationCap', color: '#6366f1' },
  { pattern: /书|阅读|电子书|期刊|知识/, icon: 'BookOpen', color: '#4f46e5' },
  { pattern: /电影|演出|展览|话剧|剧场|演唱会|影院/, icon: 'Film', color: '#e11d48' },
  { pattern: /音乐|播客|会员|影音|游戏|娱乐/, icon: 'Music', color: '#db2777' },
  { pattern: /美妆|护肤|美容|医美|美甲|香水|化妆/, icon: 'Sparkles', color: '#d946ef' },
  { pattern: /理发|美发|造型|剪发|洗剪吹/, icon: 'Scissors', color: '#a855f7' },
  { pattern: /话费|宽带|流量|通讯|云服务|软件|AI|会员订阅/, icon: 'Smartphone', color: '#2563eb' },
  { pattern: /家具|装修|软装|家电|床|桌椅|家居/, icon: 'Sofa', color: '#0d9488' },
  { pattern: /维修|家政|保洁|洗衣|快递|搬家|物业|水电/, icon: 'Wrench', color: '#64748b' },
  { pattern: /人情|随礼|份子|孝敬|父母|恋爱|约会|礼物|红包/, icon: 'HeartHandshake', color: '#f43f5e' },
  { pattern: /保险|社保|公积金|税|手续费|罚/, icon: 'Shield', color: '#475569' },
  { pattern: /兼职|副业|理财|分红|奖金|定投|储蓄|闲鱼|利息/, icon: 'PiggyBank', color: '#059669' },
  { pattern: /报销|补贴|返现/, icon: 'Receipt', color: '#14b8a6' },
  { pattern: /工资|薪资|薪酬/, icon: 'Briefcase', color: '#059669' },
  { pattern: /医疗|看病|买药|牙科|眼科|体检|挂号|药品/, icon: 'HeartPulse', color: '#ef4444' },
  { pattern: /服饰|衣服|穿搭|鞋|包/, icon: 'Shirt', color: '#d946ef' },
  { pattern: /数码|电脑|配件|耳机|摄影/, icon: 'Laptop', color: '#3b82f6' },
  { pattern: /餐饮|早餐|午餐|晚餐|外卖|食堂|饭/, icon: 'Utensils', color: '#f97316' },
];

export function recommendCategoryVisual(
  name: string,
  direction: 'expense' | 'income' = 'expense'
): { icon: string; color: string } {
  const clean = name.trim();
  if (clean) {
    for (const m of ICON_MATCHERS) {
      if (m.pattern.test(clean)) {
        return { icon: m.icon, color: m.color };
      }
    }
  }
  return direction === 'income'
    ? { icon: 'Wallet', color: '#059669' }
    : { icon: 'ShoppingBag', color: '#8b5cf6' };
}

export function mergeAllCategories(customCategories: CategoryDef[] = []): CategoryDef[] {
  return [...CATEGORIES, ...customCategories];
}

export function getCategoryDef(
  id: string,
  customCategories: CategoryDef[] = []
): CategoryDef {
  return (
    customCategories.find((c) => c.id === id) ??
    CATEGORY_MAP[id] ??
    CATEGORY_MAP.other_expense
  );
}

export function getCategoryName(
  id: string,
  customCategories: CategoryDef[] = []
): string {
  return getCategoryDef(id, customCategories).name;
}

export interface BuiltinKeywordRule {
  keywords: string[];
  categoryId: string;
  direction?: 'expense' | 'income';
}

export const BUILTIN_KEYWORD_RULES: BuiltinKeywordRule[] = [
  // Income
  { keywords: ['代发工资', '工资', '薪资'], categoryId: 'salary', direction: 'income' },
  { keywords: ['应付利息', '账户结息', '结息'], categoryId: 'interest', direction: 'income' },
  { keywords: ['代发款项', '报销', '补贴', '大学', '高校', '学院'], categoryId: 'reimburse', direction: 'income' },
  { keywords: ['群收款', '微信红包', '收款'], categoryId: 'other_income', direction: 'income' },

  // Housing & Telecom
  { keywords: ['住房租赁', '公寓', '置业', '房租', '自如', '物业', '水电', '燃气', '中国移动', '中国联通', '中国电信'], categoryId: 'housing', direction: 'expense' },

  // Medical
  { keywords: ['医院', '大药房', '智慧药房', '药房', '好药师', '门诊', '诊所', '医保', '可孚', '体检', '口腔'], categoryId: 'medical', direction: 'expense' },

  // Transport
  { keywords: ['地铁', '轨道交通', '公共交通', '公交', '一卡通', '交通卡', '市民卡', '乘车码', '通卡', '铁路', '12306', '滴滴', '哈啰', '高德', '去哪儿', '携程', '机票', '动车', '打车', '停车', '加油', '高速', '骑行', '单车', '共享单车', '充电桩'], categoryId: 'transport', direction: 'expense' },

  // Digital & Home Appliances (place before generic '烘焙' food match for kitchen appliances)
  { keywords: ['空气炸锅', '美的', '京东京造', '京造', '公牛', '苏宁', '摩米士', 'AOC', '小熊', '京东电器', '苹果', 'Apple', 'MacBook', '小米', '华为', '路由器', '插座', '烘鞋器', '电器', '数码', '照明', '灯饰', '电脑桌', '人体工学椅', '闪魔', '品胜', '花洒'], categoryId: 'digital', direction: 'expense' },

  // Food & Beverage
  { keywords: ['百度简单支付', '老乡鸡', '快餐', '小吃', '美食城', '必胜客', '瑞幸', '蜜雪冰城', '奈雪', '星巴克', '喜茶', '霸王茶姬', '麦当劳', '肯德基', '牛肉面', '手擀面', '鸭血粉丝', '餐饮', '餐厅', '饭店', '食堂', '美食', '奶茶', '咖啡', '烘焙', '茶饮', '果茶', '外卖'], categoryId: 'food', direction: 'expense' },

  // Grocery & Convenience & Vending
  { keywords: ['小象超市', '盒马', '家家悦', '鲜生', '鲜果', '量贩', '便利蜂', '罗森', '好想来', '友宝', '轻购云', '农夫山泉', '京东便利店', '便利店', '超市', '生鲜', '果蔬', '菜市场', '零售', '售货', '智能货柜', '恒生活', '零食', '良品铺子', '纯牛奶', '切果'], categoryId: 'grocery', direction: 'expense' },

  // Entertainment & Education
  { keywords: ['宽娱', '哔哩哔哩', 'bilibili', 'Steam', 'Valve', '金山办公', 'WPS', '公园', '门票', '风景区', '游船', '电影', '书店', '图书', '乐读', '教育', '教辅', '教材', '考研', '文创', '动漫', '网易云', 'QQ音乐', '爱奇艺', '腾讯视频', 'PLUS会员'], categoryId: 'entertainment', direction: 'expense' },

  // Apparel & Personal Care
  { keywords: ['卓诗尼', '全棉时代', '蕉内', '服饰', '服装', '鞋', '斗篷', '保暖内衣', '宝洁', '满婷', '颐莲', '护肤', '美容', '理发', 'SPA', '推拿'], categoryId: 'apparel', direction: 'expense' },

  // Shopping / Daily Goods
  { keywords: ['九木杂物社', '杂物社', '家居', '拖鞋', '百货', '毛巾', '纸巾', '湿厕纸', '维达', '日用', '衣架', '名创优品', '卡套'], categoryId: 'shopping', direction: 'expense' },

  // Social / Red Packet / Transfer out
  { keywords: ['微信红包', '红包', '转账'], categoryId: 'social', direction: 'expense' },
];

export const PLATFORM_CATEGORY_MAP: Record<string, string> = {
  餐饮美食: 'food',
  日用百货: 'shopping',
  清洁纸品: 'shopping',
  交通出行: 'transport',
  酒店旅游: 'transport',
  文化休闲: 'entertainment',
  图书文娱: 'entertainment',
  服饰装扮: 'apparel',
  服饰内衣: 'apparel',
  运动户外: 'apparel',
  医疗健康: 'medical',
  医疗保健: 'medical',
  家居家装: 'digital',
  数码电器: 'digital',
  电脑办公: 'digital',
  手机通讯: 'digital',
  食品酒饮: 'grocery',
  生活服务: 'housing',
  母婴亲子: 'shopping',
  母婴用品: 'shopping',
};

/**
 * Generic multi-business delivery/lifestyle platform keywords evaluated AFTER
 * specific merchant rules and platform categories so non-food items (e.g.
 * Meituan tickets, bikes, supermarket, SPA) are never hijacked into food.
 */
export const GENERIC_PLATFORM_FALLBACK_RULES: BuiltinKeywordRule[] = [
  { keywords: ['美团', '三快', '拉扎斯', '饿了么', '闪购'], categoryId: 'food', direction: 'expense' },
];
