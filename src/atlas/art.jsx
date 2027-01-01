import { default as React } from 'react';
import { ArrowRight, ArrowLeft } from 'lucide-react';
const icon = (I, size = 18) => <I size={size} strokeWidth={1.8} aria-hidden="true" />;
function Icon({ symbol, label, action, cls = '', active, disabled = false }) {
  return (
    <button
      className={'ico ' + cls}
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={action}
      disabled={disabled}
    >
      {icon(symbol, 19)}
    </button>
  );
}
function Brand() {
  return (
    <span className="word">
      <svg viewBox="0 0 34 32" width="33" height="32" fill="none" aria-hidden="true">
        <circle cx="17" cy="16" r="13.5" stroke="#0e3342" strokeWidth="2.4" />
        <circle cx="22.5" cy="10.2" r="4.2" fill="#eb552d" />
        <path d="M4.2 13.4Q17 8.4 29.8 13.4" stroke="#eb552d" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M5.4 20.5Q17 24.6 28.6 20.5" stroke="#0e3342" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="3 3" />
      </svg>
      <span>Tropic</span>
      <small className="cnBrand">回归线</small>
    </span>
  );
}
function Print({ code = 'JP', large = false }) {
  const jp = code === 'JP',
    sg = ['SG', 'HK', 'KR', 'MY', 'US'].includes(code),
    tropic = ['ID', 'TH', 'VN', 'PH'].includes(code);
  const n = 'm' + React.useId().replace(/[^a-z0-9]/gi, '');
  const sky = jp
    ? ['#36899a', '#a6d5cc', '#ffe0a4']
    : sg
      ? ['#54648b', '#e4a297', '#ffcb8e']
      : tropic
        ? ['#0e7477', '#9fc9ab', '#ffdb87']
        : ['#537da2', '#b5cdd4', '#eed0a1'];
  const ink = sg ? '#302e54' : '#063746',
    blu = sg ? '#635276' : '#206079',
    red = jp ? '#fd572e' : '#ffe398';
  let seed = 14;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const hills = (y, h) =>
    'M-60 940 ' +
    Array.from(
      { length: 100 },
      (_, i) =>
        'L' +
        (i * 17 - 50) +
        ' ' +
        (y + Math.sin(i * 0.2) * h + Math.sin(i * 0.57) * h * 0.4 + random() * h * 0.23),
    ).join(' ') +
    'V940Z';
  const city = Array.from({ length: 96 }, (_, i) => {
    let x = i * 16,
      y = 565 - random() * (sg ? 145 : 65);
    return (
      <g key={i}>
        <path d={'M' + x + ' 584V' + y + 'h20v210Z'} />
        <path
          stroke="#ffd499"
          strokeWidth="3"
          opacity=".56"
          strokeDasharray="3 8"
          d={'M' + (x + 3) + ' ' + (y + 9) + 'h16'}
        />
      </g>
    );
  });
  const birds = [
    [632, 350, 0.62],
    [707, 324, 0.88],
    [762, 299, 0.5],
    [797, 339, 0.68],
    [657, 276, 0.43],
    [1155, 225, 0.43],
    [1198, 209, 0.65],
  ];
  return (
    <svg
      aria-hidden="true"
      className={large ? 'print full' : 'print'}
      viewBox={large ? '0 0 1440 900' : '450 162 960 529'}
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        {[[...sky], ['#a5cfc8', '#409399', '#134b62'], [blu, sg ? '#eda184' : '#83aeab']].map(
          (cs, i) => (
            <linearGradient key={i} id={n + i} x1="0%" x2="0%" y1="0%" y2="100%">
              {cs.map((c, j) => (
                <stop key={j} offset={j / (cs.length - 1)} stopColor={c} />
              ))}
            </linearGradient>
          ),
        )}
      </defs>
      <path fill={'url(#' + n + '0)'} d="M0 0H1440V556H0Z" />
      <circle cx="1003" cy="316" r="131" fill={red} />
      <g fill="#ffefd1" opacity=".86">
        <path d="M45 171h329q50-1 64-14q14-12 48-10q64-48 132-5q52-13 94 16h87l-96 7-92 3-50 5zM878 274h180q69-2 75-12q24-27 65-24q60-66 125-27q33-32 117-42v92l-178 2-27 7-115 7ZM488 378l180-4q43-34 93-19q44-33 103-8l60 22h126l-176 4-40 6Z" />
        <path
          opacity=".63"
          d="M978 305l306-9 156 1v7zM350 208h210l-47 5H362zM1040 95h220l-92 5H995z"
        />
      </g>
      {birds.map(([x, y, s], i) => (
        <path
          key={i}
          transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'}
          fill={ink}
          d="M-25 -6Q-5 -7 1 1 Q9 -11 27 -13 Q12 -7 2 7L-3 5Q-11 -3 -25 -6"
        />
      ))}
      {jp && (
        <g>
          <path
            fill={'url(#' + n + '2)'}
            d="M321 521Q612 490 793 390L876 330 904 304 922 305 935 300 950 304 961 302 974 317 1068 380 Q1213 463 1490 511V588H318Z"
          />
          <path
            fill="#22536c"
            opacity=".74"
            d="M950 304L961 302 974 317 1068 380Q1213 463 1490 511H1110L958 349 1009 427 953 375 1027 494 934 347 918 387Z"
          />
          <path
            fill="#fff2d3"
            d="M739 417L805 381 878 328 904 304 922 305 935 300 950 304 961 302 974 317 1068 380 1101 399 1018 367 981 342 1004 380 959 339 981 392 944 338 938 359 927 348 899 415 912 346 869 398 886 354 819 419 861 358 800 398 827 373Z"
          />
          <path
            fill="#c0d6ce"
            d="M945 309l16-7 13 15 94 63 33 19-83-32-37-25 23 38-45-41 22 53-37-54-6 21z"
          />
        </g>
      )}
      <path fill={blu} opacity=".5" d={hills(492, 24)} />
      <path fill={blu} opacity=".78" d={hills(517, 19)} />
      <g fill={blu}>{city}</g>
      {sg && (
        <g transform="translate(885 365)" fill={ink}>
          {[0, 70, 140].map((x) => (
            <g key={x}>
              <path d={'M' + x + ' 205 l18 -183 h38 l-7 183 Z'} />
              <path
                stroke="#f1b388"
                strokeDasharray="3 6"
                strokeWidth={14}
                d={'M' + (x + 26) + ' 26l-15 164'}
              />
            </g>
          ))}
          <path d="M-12 17Q20 -9 224 0l-26 23-161 11Z" />
          <circle cx="338" cy="110" r="68" stroke={ink} fill="none" strokeWidth="5" />
          <path d="M338 110l-27 87h9l18-67 16 67h11Z" />
        </g>
      )}
      {tropic && (
        <g fill={ink}>
          {[0, 1, 2].map((i) => (
            <g
              transform={
                'translate(' + (800 + i * 116) + ' ' + (415 + (i % 2 === 1 ? -62 : 16)) + ')'
              }
              key={i}
            >
              <rect x="-29" y="14" width="58" height="210" />
              <path d="M0 -78l7 70-14 0Z" />
              {[0, 1, 2, 3, 4].map((k) => (
                <path
                  key={k}
                  transform={'translate(0 ' + k * 29 + ') scale(' + (k * 0.17 + 0.63) + ')'}
                  d="M-52 21L0-20 52 21 36 32H-36Z"
                />
              ))}
            </g>
          ))}
        </g>
      )}
      <rect width="1440" y="566" height="334" fill={'url(#' + n + '1)'} />
      {Array.from({ length: 110 }, (_, i) => {
        const y = random() * 252 + 566;
        return (
          <rect
            key={i}
            x={random() * 1550 - 100}
            y={y}
            height={random() * 2 + 0.7}
            width={12 + random() * 120}
            opacity={random() * 0.4 + 0.2}
            fill="#e3efda"
          />
        );
      })}
      {Array.from({ length: 66 }, (_, i) => (
        <rect
          key={i}
          x={930 + random() * 120}
          y={568 + i * 3.5}
          height={random() * 4}
          width={random() * 82}
          fill="#ffe1a7"
          opacity=".82"
        />
      ))}
      <path
        d="M0 329L320 423 489 506 660 566 805 603 663 608 615 632 453 642 406 666 0 728Z"
        fill="#165465"
      />
      <path d="M1440 407Q1310 477 1256 527L1118 581 1185 600H1440Z" fill={blu} />
      <path d="M0 444L370 579 620 725 1440 773V900H0Z" fill={ink} />
      {jp && (
        <g transform="translate(1208,410)" fill={ink}>
          <path d="M-32 300V0L0 -86 33 0V300ZM-3-76V-147H3V-70Z" />
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i} transform={'translate(0 ' + i * 52 + ') scale(' + (1 + i * 0.12) + ' 1)'}>
              <path d="M-66 14Q-42 13 0-34Q42 13 66 14L78 10 63 24H-62L-78 10Z" />
              <rect x="-43" width="86" y="23" height="25" />
              <path stroke="#f9a06a" strokeWidth="9" strokeDasharray="4 9" d="M-33 31H36" />
            </g>
          ))}
        </g>
      )}
      <g fill={ink}>
        {Array.from({ length: 30 }, (_, i) => {
          const x = 1034 + i * 17,
            y = 711 - (x - 1040) * 0.23 + random() * 27;
          return (
            <path
              key={i}
              transform={'translate(' + x + ' ' + y + ') scale(' + (random() * 1.4 + 0.4) + ')'}
              d="M0 12L-38 0 -21 -5 -32 -7 -11 -19 -24 -18 -8 -39 -16 -36 0 -73 15 -38 9 -40 30 -19 15 -20 35 0 11 -3V35H3Z"
            />
          );
        })}
        <path d="M832 791L1094 698 1440 625V912H0V785Z" />
      </g>
      <g fill="#082635">
        <path d="M0 751H1440V776H0Z" />
        {Array.from({ length: 13 }, (_, i) => (
          <path
            key={i}
            transform={'translate(' + i * 121 + ' 770)'}
            d="M0 137V0h118v137h-12V63A47 47 0 0 0 12 63v74Z"
          />
        ))}
      </g>
      {large && (
        <g className="train" transform="translate(516 0)">
          <g fill="#ffd7a2">
            {[0, 1, 2, 3].map((x) => (
              <g key={x} transform={'translate(' + x * 139 + ' 716)'}>
                <path d="M0 30V6Q0 0 7 0H128Q135 0 135 7V30Z" />
                <rect fill="#dc4e2d" width="135" y="18" height="10" />
                <path stroke="#083949" strokeWidth="11" strokeDasharray="10 4" d="M5 10H130" />
                <path stroke={ink} strokeWidth="5" d="M14 31H27M112 31H124" />
              </g>
            ))}
          </g>
        </g>
      )}
    </svg>
  );
}
function Gate({ login, legal, wait, local, error, retry }) {
  return (
    <main className="gate">
      <Print large />
      <div className="grain" />
      <section className="ticket">
        <Brand />
        <div className="gateTitle">
          <h1>回归线</h1>
          <span>TROPIC</span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            login(new FormData(e.currentTarget).get('password'));
          }}
        >
          {local && (
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              aria-label="本地密码"
              placeholder="本地密码"
              required
            />
          )}
          <button className="primary" type="submit" disabled={wait}>
            {wait ? '正在连接' : retry ? '重新加载' : local ? '登录本地账号' : '使用 Frost ID 登录'}{' '}
            {wait ? <i className="spin" /> : icon(ArrowRight, 20)}
          </button>
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
        </form>
        <div className="gateFoot">
          <span>{local ? '本地开发' : 'Frost ID'}</span>
          <button onClick={legal} disabled={wait}>
            法律声明
          </button>
        </div>
      </section>
      <div className="caption">
        <strong>富士山</strong>
        <span>35°21′ N　138°44′ E</span>
      </div>
    </main>
  );
}
function Legal({ close }) {
  return (
    <main className="law">
      <article>
        <button className="back" onClick={close}>
          {icon(ArrowLeft)} 返回
        </button>
        <h1>法律声明</h1>
        <h2>入境与出行</h2>
        <p>
          地图颜色和核对结果仅反映已发布规则与所选条件，不构成法律意见或入境保证。请在出发前向目的地及过境地主管机关和承运人核实最新要求。天气、商户受理、开放时间和票价可能变化，请以实际服务方公布的信息为准。
        </p>
        <h2>数据与隐私</h2>
        <p>
          登录后，行程、旅迹、收藏、证件选择和偏好保存至账号。查询天气时，采集服务向 Open-Meteo
          发送城市坐标。开启站内提醒后，通知服务接收匿名标识和出发日期。
        </p>
        <h2>来源与许可</h2>
        <p>
          世界地图采用 Natural Earth 与项目地区边界。城市目录改编自{' '}
          <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
            GeoNames cities500
          </a>
          （
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
            CC BY 4.0
          </a>
          ）。局部道路和水系来自{' '}
          <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
            OpenFreeMap
          </a>
          ，©{' '}
          <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
            OpenMapTiles
          </a>
          ，©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            OpenStreetMap 贡献者
          </a>
          （ODbL 1.0）。本地街区图仅覆盖部分热门城市。旗帜来自 flag-icons，图标来自
          Lucide。证件封面来自 Wikimedia Commons，署名见项目来源清单。使用 Archivo 与 Noto Sans SC
          字体子集，均为 SIL Open Font License 1.1。天气来自 Open-Meteo。
        </p>
      </article>
    </main>
  );
}

export { Gate, Legal, Icon, Brand, icon, Print };
