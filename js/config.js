/* 守云人 · 配置表（设备 / 天气 / 客户 / 站级 / 季节）。数值为首版基准值。 */
(function (CK) {
  'use strict';

  const START = {
    funds: 10000,
    countyBase: 4000,
    stationName: '望海岭气象站',
    altitude: 1400,
    startMonth: 3,
    daysPerMonth: 30,
    mvpDays: 30,
  };

  // 1x 时 07:00—24:00（17 小时）约 12 秒
  const SPEED_MIN_PER_SEC = { 1: 85, 2: 170, 4: 340 };

  const PHASES = [
    { key: 'morning', name: '早', start: 7, end: 12 },
    { key: 'afternoon', name: '午', start: 13, end: 18 },
    { key: 'evening', name: '晚', start: 19, end: 24 },
  ];

  const OBS_NODES = [
    { key: 'o07', hour: 7, close: 12, label: '07 时早观', rainFrom: -4 },
    { key: 'o14', hour: 14, close: 18, label: '14 时午观', rainFrom: 7 },
    { key: 'o20', hour: 20, close: 24, label: '20 时晚观', rainFrom: 14 },
  ];

  const BALLOON = { cost: 60, slots: [{ key: 'am', from: 7, to: 12, label: '07 时放球' }, { key: 'pm', from: 19, to: 24, label: '19 时放球' }] };

  // 变量：kind=add 为绝对误差，rel 为相对误差；tol 为“读数准确”的允许偏差
  const VARS = {
    T: { name: '气温', unit: '℃', kind: 'add', tol: 0.6, digits: 1 },
    RH: { name: '相对湿度', unit: '%', kind: 'add', tol: 5, digits: 0 },
    P: { name: '气压', unit: 'hPa', kind: 'add', tol: 1.2, digits: 1 },
    W: { name: '风速', unit: 'm/s', kind: 'rel', tol: 0.1, min: 0.6, digits: 1 },
    WD: { name: '风向', unit: '°', kind: 'add', tol: 25, digits: 0 },
    R: { name: '降水量', unit: 'mm', kind: 'rel', tol: 0.05, min: 0.3, digits: 1 },
    S: { name: '日照', unit: 'h', kind: 'add', tol: 0.5, digits: 1 },
    TG: { name: '地温', unit: '℃', kind: 'add', tol: 0.8, digits: 1 },
  };

  const INSTRUMENTS = [
    { id: 'thermo', name: '百叶箱温湿度计', price: 800, failRate: 0.04, calDays: 30, calCost: 50, vars: ['T', 'RH'] },
    { id: 'rain', name: '雨量筒', price: 600, failRate: 0.03, calDays: 30, calCost: 30, vars: ['R'] },
    { id: 'wind', name: '风向风速仪', price: 1200, failRate: 0.06, calDays: 30, calCost: 80, vars: ['W', 'WD'] },
    { id: 'baro', name: '气压计', price: 900, failRate: 0.03, calDays: 30, calCost: 60, vars: ['P'] },
    { id: 'sun', name: '日照计', price: 700, failRate: 0.02, calDays: 60, calCost: 40, vars: ['S'] },
    { id: 'ground', name: '地温计', price: 500, failRate: 0.02, calDays: 60, calCost: 30, vars: ['TG'] },
  ];

  const UPGRADES = [
    { id: 'autoStation', name: '自动气象站', price: 8000, desc: '三个观测节点自动采集，读数准确，完整率 +20%', mvp: true },
    { id: 'satellite', name: '卫星云图终端', price: 12000, desc: '解锁云图分析，48 小时趋势更准', mvp: false },
    { id: 'radar', name: '天气雷达终端', price: 18000, desc: '解锁雷达回波，强降水/台风预报 +15%', mvp: false },
    { id: 'generator', name: '备用发电机', price: 5000, desc: '断电后维持 3 天观测与通信', mvp: false },
    { id: 'satPhone', name: '卫星电话', price: 3500, desc: '通信中断时仍能发预警', mvp: false },
    { id: 'fieldBrace', name: '观测场加固', price: 4000, desc: '台风损毁率 −60%', mvp: false },
  ];

  const PHENOMENA = ['晴', '多云', '阴', '小雨', '中到大雨', '暴雨', '雷阵雨', '台风外围'];
  const PHENO_NEIGHBORS = {
    '晴': ['多云'],
    '多云': ['晴', '阴'],
    '阴': ['多云', '小雨'],
    '小雨': ['阴', '中到大雨', '雷阵雨'],
    '中到大雨': ['小雨', '暴雨', '雷阵雨'],
    '暴雨': ['中到大雨', '雷阵雨', '台风外围'],
    '雷阵雨': ['小雨', '中到大雨', '暴雨'],
    '台风外围': ['暴雨', '中到大雨'],
  };
  const RAINY = ['小雨', '中到大雨', '暴雨', '雷阵雨', '台风外围'];

  const WIND_BUCKETS = ['≤3 级', '4—5 级', '6—7 级', '8 级以上'];

  const HAZARDS = [
    { id: 'frost', name: '霜冻', w: 1 },
    { id: 'gale', name: '大风', w: 1 },
    { id: 'rainstorm', name: '暴雨', w: 2 },
    { id: 'coldwave', name: '寒潮', w: 2 },
    { id: 'typhoon', name: '台风', w: 2 },
  ];

  const CLIENTS = [
    {
      id: 'wedding', name: '囍事婚庆', contact: '苏小姐', fee: 800, offerDay: 2,
      need: '周末天气、户外婚礼', metric: 'weekend', metricName: '周末准确率', threshold: 0.7,
      lines: {
        offer: '站长您好！我们周末有户外婚礼，能不能每周五帮我们看看周末会不会下雨？',
        hit: '周末天气跟您说的一样，新人特别满意！',
        miss: '说好的晴天，结果仪式淋成了落汤鸡……',
        visit: '您给我们讲了怎么看云，以后我也能帮新人留个心眼了。',
        lost: '这个月周末都没报准，我们先不续了。',
      },
    },
    {
      id: 'tea', name: '春茶合作社', contact: '陈伯', fee: 1200, offerDay: 4,
      need: '霜冻、倒春寒、开采期降雨', metric: 'frost', metricName: '霜冻准确率', threshold: 0.7,
      lines: {
        offer: '后生，春茶快开采了，最怕倒春寒打霜。你那山顶看得远，能早点告诉我吗？',
        hit: '多亏你提前说要打霜，连夜盖了膜，茶芽保住了！',
        miss: '昨夜打了霜，没人通知，嫩芽冻黑了一片……',
        visit: '你来茶园讲了霜冻怎么看，社员们都记住了。',
        lost: '霜冻报不准，我们还是自己看天吧。',
      },
    },
    {
      id: 'scenic', name: '云顶景区', contact: '林经理', fee: 2000, offerDay: 11, needRep: 1,
      need: '周末客流、云海概率、暴雨', metric: 'weekendScenic', metricName: '周末准确率', threshold: 0.65,
      lines: {
        offer: '听说望海岭站报得准！我们想做周末云海预测和暴雨提醒，合作一下？',
        hit: '周末客流安排得刚好，游客说云海太值了！',
        miss: '报了好天气，结果周末下雨退票一大堆。',
        visit: '您在游客中心做了场看云讲座，反响很好。',
        lost: '周末准确率太低，合作暂停。',
      },
    },
  ];

  const RANKS = [
    { level: 1, name: '三级艰苦站', req: '开局' },
    { level: 2, name: '二级气象站', req: '月数据完整率 ≥90%、客户 ≥3' },
    { level: 3, name: '一级气象站', req: '年度准确率 ≥75%、完成 2 次重大过程预警' },
    { level: 4, name: '区域气象中心', req: '下设 2 个自动站、年度评比前列' },
  ];

  const REP_LEVELS = [0, 10, 25, 45, 70, 100];

  // 山顶 1,400 米：气温为日均值，range 为日较差，rh 为基础湿度
  // sys 为天气系统出现权重；gap 为系统平均间隔（小时）
  const SEASONS = {
    1: { t: 1, range: 7, rh: 68, pOff: 9, wind: 4.2, wdir: 340, conv: 0, gap: 90, sys: { cold_front: 4, low: 2, high: 4, typhoon: 0 } },
    2: { t: 4.5, range: 7, rh: 72, pOff: 7, wind: 4.0, wdir: 345, conv: 0, gap: 84, sys: { cold_front: 4, low: 3, high: 3, typhoon: 0 } },
    3: { t: 8.5, range: 8, rh: 75, pOff: 4, wind: 3.8, wdir: 20, conv: 0.03, gap: 80, sys: { cold_front: 4, low: 4, high: 3, typhoon: 0 } },
    4: { t: 12.5, range: 8, rh: 78, pOff: 1, wind: 3.6, wdir: 120, conv: 0.08, gap: 80, sys: { cold_front: 3, low: 5, high: 3, typhoon: 0 } },
    5: { t: 16.5, range: 7.5, rh: 82, pOff: -2, wind: 3.4, wdir: 160, conv: 0.18, gap: 72, sys: { cold_front: 2, low: 6, high: 2, typhoon: 0 } },
    6: { t: 19.5, range: 6.5, rh: 86, pOff: -5, wind: 3.4, wdir: 190, conv: 0.25, gap: 70, sys: { cold_front: 1, low: 7, high: 2, typhoon: 0.3 } },
    7: { t: 22.5, range: 7, rh: 82, pOff: -6, wind: 3.6, wdir: 200, conv: 0.35, gap: 90, sys: { cold_front: 0, low: 3, high: 5, typhoon: 1.5 } },
    8: { t: 22.5, range: 7, rh: 82, pOff: -6, wind: 3.8, wdir: 160, conv: 0.32, gap: 90, sys: { cold_front: 0, low: 3, high: 4, typhoon: 2 } },
    9: { t: 19.5, range: 7.5, rh: 78, pOff: -1, wind: 3.8, wdir: 60, conv: 0.15, gap: 90, sys: { cold_front: 1, low: 3, high: 4, typhoon: 1.5 } },
    10: { t: 14.5, range: 8.5, rh: 72, pOff: 4, wind: 3.6, wdir: 30, conv: 0.03, gap: 96, sys: { cold_front: 3, low: 2, high: 6, typhoon: 0.4 } },
    11: { t: 9, range: 8.5, rh: 70, pOff: 7, wind: 3.9, wdir: 350, conv: 0, gap: 90, sys: { cold_front: 4, low: 2, high: 5, typhoon: 0 } },
    12: { t: 3.5, range: 7.5, rh: 66, pOff: 9, wind: 4.2, wdir: 340, conv: 0, gap: 90, sys: { cold_front: 5, low: 2, high: 4, typhoon: 0 } },
  };

  const FROST_MONTHS = [3, 4, 10, 11];

  // 二十四节气（按 30 天/月的游戏历近似）
  const SOLAR_TERMS = [
    [2, 4, '立春'], [2, 19, '雨水'], [3, 6, '惊蛰'], [3, 21, '春分'], [4, 5, '清明'], [4, 20, '谷雨'],
    [5, 6, '立夏'], [5, 21, '小满'], [6, 6, '芒种'], [6, 21, '夏至'], [7, 7, '小暑'], [7, 23, '大暑'],
    [8, 8, '立秋'], [8, 23, '处暑'], [9, 8, '白露'], [9, 23, '秋分'], [10, 8, '寒露'], [10, 23, '霜降'],
    [11, 7, '立冬'], [11, 22, '小雪'], [12, 7, '大雪'], [12, 22, '冬至'], [1, 5, '小寒'], [1, 20, '大寒'],
  ];

  const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

  const LOCAL_TIPS = [
    { id: 'southNorth', minDays: 8, text: '望海岭经验：南风转北风、气压回升后，次日早晨常出现全天最低温。' },
    { id: 'lowRain', minDays: 12, text: '望海岭经验：天气图上低压中心离站不到 1 天路程，且湿度 ≥85%，次日多半有雨。' },
    { id: 'frostNight', minDays: 16, text: '望海岭经验：春季冷锋过境后若转晴、夜里风小，后半夜最容易打霜。' },
    { id: 'cloudSea', minDays: 20, text: '望海岭经验：前一天下过雨、当天早晨转晴且风小，山下易出云海。' },
  ];

  CK.config = {
    START, SPEED_MIN_PER_SEC, PHASES, OBS_NODES, BALLOON, VARS, INSTRUMENTS, UPGRADES,
    PHENOMENA, PHENO_NEIGHBORS, RAINY, WIND_BUCKETS, HAZARDS, CLIENTS, RANKS, REP_LEVELS,
    SEASONS, FROST_MONTHS, SOLAR_TERMS, WEEKDAYS, LOCAL_TIPS,
  };
})(globalThis.CK = globalThis.CK || {});
