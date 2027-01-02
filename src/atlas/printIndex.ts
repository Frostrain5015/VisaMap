/**
 * 目的地与城市海报元数据索引：
 * 建立 GeoNames 城市 ID、国家代码与本地矢量海报资源的映射表。
 */
export interface PrintEntry {
  key: string;
  code: string;
  cityId: number | null;
  name: string;
  scene: string;
  site?: string;
  isCover: boolean;
  isSight: boolean;
}
function city(
  key: string,
  code: string,
  cityId: number | null,
  name: string,
  scene: string,
  site?: string,
): PrintEntry {
  return { key, code, cityId, name, scene, site, isCover: false, isSight: false };
}
function cover(...args: Parameters<typeof city>): PrintEntry {
  return { ...city(...args), isCover: true };
}
function sight(key: string, code: string, cityId: number, name: string, scene: string): PrintEntry {
  return { ...city(key, code, cityId, name, scene), isSight: true };
}

// City IDs and site names follow the atlas. Region covers have no city target.
export const prints: PrintEntry[] = [
  cover('tokyo', 'JP', 1850147, '东京', '富士山'),
  cover('singapore', 'SG', 1880252, '新加坡', '滨海湾', '滨海湾花园'),
  cover('bali', 'ID', null, '巴厘岛', '分体门'),
  cover('hong-kong', 'HK', 1819729, '中国香港', '维多利亚港'),
  cover('bangkok', 'TH', 1609350, '曼谷', '郑王庙'),
  cover('paris', 'FR', 2988507, '巴黎', '塞纳河', '埃菲尔铁塔'),
  cover('kuala-lumpur', 'MY', 1735161, '吉隆坡', '双子塔'),
  cover('seoul', 'KR', 1835848, '首尔', '北村', '南山塔'),
  cover('macau', 'MO', 1821274, '中国澳门', '大三巴牌坊'),
  cover('sydney', 'AU', 2147714, '悉尼', '悉尼港', '悉尼歌剧院'),
  cover('maldives', 'MV', null, '马尔代夫', '珊瑚环礁'),
  cover('iceland', 'IS', null, '冰岛', '北极光'),
  cover('taipei', 'TW', 1668341, '台北', '象山', '台北 101'),
  cover('beijing', 'CN', 1816670, '北京', '祈年殿', '天坛'),
  cover('london', 'GB', 2643743, '伦敦', '塔桥'),
  cover('rome', 'IT', 3169070, '罗马', '斗兽场'),
  cover('berlin', 'DE', 2950159, '柏林', '勃兰登堡门'),
  cover('bled', 'SI', 3203925, '布莱德', '布莱德湖'),
  cover('faroe', 'FO', null, '法罗群岛', '北大西洋'),
  cover('tbilisi', 'GE', 611717, '第比利斯', '纳里卡拉要塞'),
  cover('kotor', 'ME', 3197538, '科托尔', '科托尔湾', '科托尔古城'),
  cover('moscow', 'RU', 524901, '莫斯科', '克里姆林宫'),
  cover('rio', 'BR', 3451190, '里约热内卢', '救世基督像'),
  cover('giza', 'EG', 360995, '吉萨', '金字塔群'),
  cover('istanbul', 'TR', 745044, '伊斯坦布尔', '圣索菲亚大教堂'),
  cover('siem-reap', 'KH', 1822214, '暹粒', '吴哥窟'),
  cover('agra', 'IN', 1279259, '阿格拉', '泰姬陵'),
  cover('athens', 'GR', 264371, '雅典', '雅典卫城'),
  cover('cape-town', 'ZA', 3369157, '开普敦', '桌山'),
  cover('lisbon', 'PT', 2267057, '里斯本', '阿尔法玛'),
  cover('dubai', 'AE', 292223, '迪拜', '哈利法塔'),
  cover('amsterdam', 'NL', 2759794, '阿姆斯特丹', '运河带'),
  cover('samarkand', 'UZ', 1216265, '撒马尔罕', '雷吉斯坦广场'),
  cover('barcelona', 'ES', 3128760, '巴塞罗那', '圣家堂'),
  cover('san-francisco', 'US', 5391959, '旧金山', '金门大桥'),
  cover('zermatt', 'CH', 2657928, '采尔马特', '马特洪峰'),
  city('yokohama', 'JP', 1848354, '横滨', '港未来', '未来港'),
  city('shanghai', 'CN', 1796236, '上海', '黄浦江', '外滩'),
  city('hangzhou', 'CN', 1808926, '杭州', '三潭印月', '西湖'),
  city('lhasa', 'CN', 1280737, '拉萨', '布达拉宫'),
  city('kyoto', 'JP', 1857910, '京都', '伏见稻荷大社'),
  city('osaka', 'JP', 1853909, '大阪', '大阪城'),
  city('nice', 'FR', 2990440, '尼斯', '天使湾', '英国人漫步大道'),
  city('venice', 'IT', 3164603, '威尼斯', '里亚托桥'),
  city('george-town', 'MY', 1735106, '乔治市', '姓周桥'),
  city('busan', 'KR', 1838524, '釜山', '甘川文化村'),
  city('new-york', 'US', 5128581, '纽约', '布鲁克林大桥'),
  city('chongqing', 'CN', 1814906, '重庆', '洪崖洞'),
  city('guangzhou', 'CN', 1809858, '广州', '广州塔'),
  city('shenzhen', 'CN', 1795565, '深圳', '深圳湾', '深圳湾公园'),
  city('xiamen', 'CN', 1790645, '厦门', '鼓浪屿'),
  city('sanya', 'CN', 1796556, '三亚', '天涯海角'),
  city('qingdao', 'CN', 1797929, '青岛', '栈桥'),
  city('hakone', 'JP', 1863357, '箱根', '芦之湖'),
  city('phuket', 'TH', 1151254, '普吉岛', '老城', '普吉老城'),
  city('nanjing', 'CN', 1799962, '南京', '秦淮河', '夫子庙秦淮河'),
  city('suzhou', 'CN', 1886760, '苏州', '拙政园'),
  city('kunming', 'CN', 1804651, '昆明', '滇池', '滇池海埂大坝'),
  city('dali', 'CN', 1814093, '大理', '洱海', '洱海生态廊道'),
  city('guilin', 'CN', 1809498, '桂林', '象鼻山'),
  city('changsha', 'CN', 1815577, '长沙', '橘子洲', '橘子洲头'),
  city('nara', 'JP', 1855612, '奈良', '奈良公园'),
  city('kamakura', 'JP', 1860672, '镰仓', '高德院', '镰仓大佛'),
  city('chiang-mai', 'TH', 1153671, '清迈', '契迪龙寺'),
  city('chengdu', 'CN', 1815286, '成都', '武侯祠'),
  city('xian', 'CN', 1790630, '西安', '大雁塔'),
  city('sapporo', 'JP', 2128295, '札幌', '大通公园', '札幌电视塔'),
  city('vik', 'IS', 2625252, '维克镇', '黑沙滩'),
  city('grindelwald', 'CH', 2660498, '格林德瓦', '艾格峰'),
  city('lijiang', 'CN', 1813253, '丽江', '玉龙雪山'),
  city('harbin', 'CN', 2037013, '哈尔滨', '圣索菲亚教堂'),
  city('lyon', 'FR', 2996944, '里昂', '富维耶山', '富维耶圣母院'),
  city('florence', 'IT', 3176959, '佛罗伦萨', '圣母百花大教堂'),
  city('melbourne', 'AU', 2158177, '墨尔本', '弗林德斯街车站'),
  city('edinburgh', 'GB', 2650225, '爱丁堡', '城堡岩', '爱丁堡城堡'),
  city('munich', 'DE', 2867714, '慕尼黑', '玛利亚广场'),
  city('madrid', 'ES', 3117735, '马德里', '马德里王宫'),
  city('kawaguchiko', 'JP', 7281819, '富士河口湖町', '大石公园'),
  city('ubud', 'ID', 1622846, '乌布', '萨拉斯瓦蒂寺'),
  city('denpasar', 'ID', 1645528, '登巴萨', '沙努尔', '沙努尔海滩'),
  city('male', 'MV', 1282027, '马累', '鱼市码头', '马累鱼市'),
  city('reykjavik', 'IS', 3413829, '雷克雅未克', '哈尔格林姆教堂'),
  city('torshavn', 'FO', 2611396, '托尔斯港', '廷加内斯'),
  sight('kiyomizu', 'JP', 1857910, '京都', '清水寺'),
  sight('kinkakuji', 'JP', 1857910, '京都', '金阁寺'),
  sight('arashiyama', 'JP', 1857910, '京都', '岚山竹林'),
  sight('nijo', 'JP', 1857910, '京都', '二条城'),
  sight('dotonbori', 'JP', 1853909, '大阪', '道顿堀'),
  sight('tsutenkaku', 'JP', 1853909, '大阪', '通天阁'),
];
export const covers = new Map(prints.filter((p) => p.isCover).map((p) => [p.code, p]));
export const posters = [...covers.keys()];
export const cityPrints = new Map<number, PrintEntry>();
const sites = new Map<string, PrintEntry>();
for (const entry of prints) {
  if (entry.cityId == null) continue;
  if (!entry.isSight) cityPrints.set(entry.cityId, entry);
  sites.set(entry.cityId + '-' + entry.scene, entry);
  if (entry.site) sites.set(entry.cityId + '-' + entry.site, entry);
}
export function printFor(town: { id: number }, spot?: readonly unknown[] | null) {
  return spot ? sites.get(town.id + '-' + spot[0]) : cityPrints.get(town.id);
}
