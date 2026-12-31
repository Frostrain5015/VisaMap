import { default as React, useState, useRef, useLayoutEffect } from 'react';
import { Print, Icon, icon } from './art.jsx';
import { shortName, find, reduce, FlagImg } from './shared.jsx';
import { trim } from './briefing.jsx';
import { region, primaryCity } from './resources.jsx';
import { ChevronLeft, ChevronRight, X, ArrowRight, Layers } from 'lucide-react';
import { cityIndex } from './catalog.jsx';
const designs = {
  JP: ['富士山', 'Fuji'],
  SG: ['滨海湾', 'Marina Bay'],
  ID: ['巴厘岛', 'Bali'],
  HK: ['维多利亚港', 'Victoria Harbour'],
  TH: ['湄南河', 'Chao Phraya'],
  FR: ['塞纳河', 'Seine'],
  MY: ['双子塔', 'Petronas Towers'],
  KR: ['南山', 'Namsan'],
  MO: ['大三巴', 'St. Paul’s'],
  AU: ['悉尼港', 'Sydney Harbour'],
  MV: ['珊瑚环礁', 'Coral Atolls'],
  IS: ['北极光', 'Aurora'],
  TW: ['台北 101', 'Taipei 101'],
  CN: ['祈年殿', 'Temple of Heaven'],
  GB: ['泰晤士河', 'Thames'],
  IT: ['斗兽场', 'Colosseum'],
  DE: ['勃兰登堡门', 'Brandenburg Gate'],
  SI: ['布莱德湖', 'Lake Bled'],
  FO: ['北大西洋', 'North Atlantic'],
  GE: ['第比利斯老城', 'Old Tbilisi'],
  ME: ['科托尔湾', 'Bay of Kotor'],
};
const posters = Object.keys(designs);
const palettes = [
  ['#136680', '#ffce92', '#ffe4ac', '#52638a', '#273f6c', '#102d49', '#f76538'],
  ['#74b4b0', '#ffe3a9', '#ffe88c', '#67a594', '#267674', '#094045', '#ea653b'],
  ['#192552', '#b87786', '#ffc389', '#655080', '#343366', '#141c44', '#ff9b47'],
  ['#d66a55', '#ffd38a', '#ffefba', '#be694c', '#844055', '#392d4e', '#f5ba68'],
  ['#335874', '#aaded8', '#f3f4da', '#6e9cac', '#286680', '#112f46', '#e84d35'],
  ['#36789e', '#f5dec0', '#fff1bf', '#7b94a9', '#425272', '#213351', '#c0452d'],
  ['#081a36', '#0c6981', '#c6e9ce', '#407285', '#185074', '#091d3a', '#ffae60'],
];
const col = {
  SG: 2,
  ID: 3,
  HK: 0,
  TH: 3,
  FR: 5,
  MY: 1,
  KR: 2,
  MO: 3,
  AU: 4,
  MV: 1,
  IS: 6,
  TW: 0,
  CN: 5,
  GB: 4,
  IT: 3,
  DE: 0,
  SI: 1,
  FO: 4,
  GE: 3,
  ME: 5,
};
const seq = (n, fn) =>
  Array.from({ length: n }, (_, i) => <React.Fragment key={i}>{fn(i)}</React.Fragment>);
function Poster({ c }) {
  const n = 'p' + React.useId().replace(/[^a-z0-9]/gi, '');
  if (c === 'JP') return <Print />;
  const [top, bottom, pale, far, mid, ink, hot] = palettes[col[c] ?? 0];
  const water = ['HK', 'AU', 'TH', 'SG', 'MV', 'SI', 'FO', 'ME', 'GB', 'FR', 'IS'].includes(c),
    skyline = ['HK', 'SG', 'MY', 'TW', 'AU', 'KR', 'GB', 'DE', 'FR', 'CN'].includes(c);
  let seed = c.charCodeAt(0) * 17403 + c.charCodeAt(1) * 211;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const peaks = (base, h) =>
    'M-5 330 ' +
    Array.from(
      { length: 30 },
      (_, i) =>
        'L' +
        (i * 26 - 5) +
        ' ' +
        (base - (0.27 * rnd() + 0.35 * Math.sin(i * 0.39 + col[c]) + 0.4) * h),
    ).join(' ') +
    ' V340Z';
  const bridge = (x, y, w, h) => (
    <g
      transform={'translate(' + x + ' ' + y + ') scale(' + w / 340 + ' ' + h / 106 + ')'}
      stroke={ink}
      fill="none"
    >
      <path d="M0 92Q170 -82 340 92M0 92Q170 -109 340 92M0 92H340" strokeWidth="6" />
      {seq(15, (i) => {
        const a = (i + 1) / 16;
        return <path d={'M' + a * 340 + ' 91v-' + 344 * a * (1 - a)} strokeWidth="2" />;
      })}
    </g>
  );
  const boat = (x, y, s, red = false) => (
    <g transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'}>
      <path fill={ink} d="M-34 0H43L30 9H-24ZM-1-71H1V4H-1Z" />
      <path fill={red ? '#e64423' : pale} d="M-4-66L-31-4H-4ZM4-61Q33-36 30-5H4Z" />
      <path stroke={ink} strokeWidth="1.6" fill="none" d="M5-44h11M5-31h20M5-19h24" />
    </g>
  );
  const roof = (x, y, s, fill = ink) => (
    <g transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'}>
      <path d="M-106 15Q-50 19 0-28Q50 19 106 15L95 24H-95Z" fill={fill} />
      <path d="M-104 16Q0 24 104 16" stroke={pale} strokeWidth="2" fill="none" />
    </g>
  );
  const tree = (x, y, s) => (
    <g transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'} fill={ink}>
      <path d="M-6 2Q-6-94 35-140Q6-77 6 3Z" />
      <path d="M30-135Q-16-155-45-85Q-10-112 30-135Q-20-144-48-123Q-23-170 32-143Q-3-174-19-166Q12-185 35-146Q55-195 102-175Q71-165 40-142Q89-157 111-99Q62-135 38-136Q73-111 49-75Q48-106 30-135Q11-112 0-97Z" />
    </g>
  );
  const spire = (x, y, scale = 1) => (
    <g transform={'translate(' + x + ' ' + y + ') scale(' + scale + ')'}>
      <path d="M-27 0V-142H-18V-174H-9V-194H-4L0-226 4-194H9V-174H18V-142H27V0Z" fill={ink} />
      <path fill={pale} d="M-20-140H-6V0H-20Z" opacity=".45" />
      {seq(18, (i) => (
        <path d={'M-29 ' + -8 * i + 'h58'} stroke={mid} strokeWidth="3" />
      ))}
    </g>
  );
  const house = (x, y, s, base = pale, roof = hot) => (
    <g transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'}>
      <path d="M0 0V-28H48V0Z" fill={base} />
      <path d="M-3-27l16-17h25l14 17Z" fill={roof} />
      <path d="M6 -19h7v8h-7zM22 -19h7V0h-7zM36-19h6v8h-6z" fill={ink} />
    </g>
  );
  const church = (x, y, s) => (
    <g transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'}>
      <path d="M-50 0v-47h85V0zM-21 0v-90h28V0Z" fill={pale} />
      <path d="M-57-44l28-29h37l36 29zM-25-88l18-68 18 68Z" fill={hot} />
      <path d="M-12-84h9v17h-9ZM-9-152v-17h4v17zM-14-164h14v3h-14Z" fill={ink} />
    </g>
  );
  const tor = (x, y, s) => (
    <g fill={ink} transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'}>
      <path d="M-6 0L-4-106H4L6 0ZM-14-106h28v-31h-28ZM-1-137l1-70 2 70Z" />
      <path d="M-12-128h24m-23 11h22" stroke={hot} strokeWidth="4" />
    </g>
  );
  const mountain = ['SI', 'FO', 'IS', 'ME', 'GE', 'ID'].includes(c);
  const sun =
    c === 'IS'
      ? [588, 70, 22]
      : c === 'ID'
        ? [491, 104, 69]
        : c === 'AU'
          ? [184, 102, 52]
          : [270 + Math.floor(rnd() * 347), 83 + rnd() * 44, 35 + rnd() * 38];
  return (
    <svg
      className="print"
      aria-hidden="true"
      viewBox="0 0 720 320"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id={n} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={top} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
        <linearGradient id={n + 'w'} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={c === 'MV' ? '#73dfca' : far} />
          <stop offset="1" stopColor={c === 'MV' ? '#168695' : mid} />
        </linearGradient>
      </defs>
      <path fill={'url(#' + n + ')'} d="M0 0H720V321H0Z" />
      <circle
        cx={sun[0]}
        cy={sun[1]}
        r={sun[2]}
        fill={c === 'MO' || c === 'CN' ? '#ee4c27' : pale}
      />
      {c === 'IS' ? (
        <>
          {seq(60, (i) => (
            <circle cx={rnd() * 720} cy={rnd() * 150} r={rnd() * 1.4} fill={pale} />
          ))}
          {seq(26, (i) => (
            <path
              d={
                'M-20 ' +
                (10 + i * 2) +
                'C216 220 215 ' +
                (-97 + i * 6) +
                ' 390 ' +
                (78 + i * 2) +
                'S630 28 730 ' +
                (16 + i)
              }
              stroke="#6dffca"
              strokeWidth="3"
              fill="none"
              opacity={0.04 + i * 0.013}
            />
          ))}
        </>
      ) : (
        <g fill={pale} opacity=".68">
          {seq(7, (i) => (
            <path
              transform={
                'translate(' +
                (rnd() * 850 - 110) +
                ' ' +
                (42 + rnd() * 115) +
                ') scale(' +
                (rnd() + 0.45) +
                ')'
              }
              d="M-117 1L-47 -3Q-27 -19 -6 -12Q22 -35 43 -8Q62 -5 68 -4L129 0Z"
            />
          ))}
        </g>
      )}
      {c !== 'MV' && <path d={peaks(206, mountain ? 123 : 54)} fill={far} />}
      {c !== 'MV' && <path d={peaks(236, mountain ? 90 : 35)} fill={mid} />}
      {skyline && (
        <g fill={mid}>
          {seq(46, (i) => {
            let h = rnd() * (c === 'HK' || c === 'SG' ? 99 : 53) + 9;
            return (
              <g transform={'translate(' + i * 16 + ' 238)'}>
                <rect x="0" y={-h} height={h + 6} width="18" />
                <path
                  stroke={pale}
                  strokeWidth="2"
                  strokeDasharray="3 5"
                  d={'M4 -5v-' + h * 0.88 + 'M12 -5v-' + h * 0.9}
                  opacity={0.68 * rnd()}
                />
              </g>
            );
          })}
        </g>
      )}
      {c === 'SG' && (
        <g fill={ink}>
          <circle cx="605" cy="167" r="61" fill="none" stroke={ink} strokeWidth="3" />
          {seq(16, (i) => (
            <g transform={'rotate(' + i * 22.5 + ' 605 167)'}>
              <circle cx="605" cy="105" r="4" />
              <path stroke={ink} d="M605 106V167" />
            </g>
          ))}
          <path d="M580 232l25-71 25 71h-8l-17-52-17 52Z" />
          {seq(3, (i) => (
            <g transform={'translate(' + (322 + 63 * i) + ' 0)'}>
              <path d="M0 239L17 97H56L47 239Z" />
              <path d="M8 239L25 97H43L38 239Z" fill={far} />
              {seq(18, (j) => (
                <path
                  d={'M' + (19 - j * 0.62) + ' ' + (105 + j * 7) + 'h32'}
                  stroke={ink}
                  strokeWidth="2"
                />
              ))}
            </g>
          ))}
          <path d="M309 91Q331 65 534 75L508 99Q441 111 341 110Z" />
          <path fill={pale} d="M312 93L526 79 520 84 323 98Z" />
          {seq(7, (i) => (
            <ellipse
              cx="263"
              cy="204"
              rx="9"
              ry="33"
              fill={pale}
              transform={'rotate(' + (i * 23 - 69) + ' 263 236)'}
            />
          ))}
        </g>
      )}
      {c === 'HK' && (
        <g fill={ink}>
          <path d="M286 232V112H298V89H309V64H326V80H345V232ZM421 232V54L475 115V232ZM578 232V108L599 91 621 108V232Z" />
          <path
            fill="none"
            d="M421 216L475 168 421 112 475 115 421 168 475 216M422 66V31M433 76V42M297 115V230M310 87V231M602 112V220"
            stroke={bottom}
            strokeWidth="3"
          />
        </g>
      )}
      {c === 'MY' && (
        <>
          {spire(403, 254)}
          {spire(494, 254)}
          <path d="M421 164H474L420 178H480" stroke={ink} strokeWidth="6" fill="none" />
          {tor(248, 244, 0.78)}
        </>
      )}
      {c === 'TW' && (
        <g fill={ink} transform="translate(465 240)">
          <path d="M-32 0h64l-8 -49H-24zM-9-200H9V-174H-9ZM-2-200h4v-33h-4Z" />
          {seq(8, (i) => (
            <g transform={'translate(0 ' + (-52 - i * 17) + ')'}>
              <path d="M-19 0L-25-16H25L19 0Z" />
              <path fill={far} d="M-17-3L-21-15H-2V-3Z" />
            </g>
          ))}
        </g>
      )}
      {c === 'KR' && (
        <>
          <path fill={ink} d="M0 230Q90 135 157 179T378 212T610 158L720 154V335H0Z" />
          {tor(553, 168, 0.68)}
          <rect x="249" width="144" height="80" y="184" fill={hot} />
          {roof(321, 175, 0.92, pale)}
          {roof(321, 206, 1.16, mid)}
          {seq(6, (i) => (
            <rect x={258 + i * 23} y="232" width="12" height="30" fill={ink} />
          ))}
        </>
      )}
      {c === 'FR' && (
        <g fill={ink} transform="translate(478 237)">
          <path
            fillRule="evenodd"
            d="M-89 1Q-13 -85-7-207H7Q13-85 89 1H45Q0-64-45 1ZM0-137L-30-44H30Z"
          />
          <path d="M-53-46H53M-28-109H28M-10-205H10" stroke={ink} strokeWidth="8" />
          <path d="M0-210V-230" stroke={ink} strokeWidth="3" />
          {seq(11, (i) => (
            <path
              d={
                'M-' +
                (11 + i * 4) +
                ' ' +
                (-160 + 13 * i) +
                'l' +
                (7 + i * 1.7) +
                ' 9m' +
                (7 + i * 4) +
                ' -9l' +
                (8 + i * 1.2) +
                ' 9'
              }
              stroke={far}
              strokeWidth="3"
            />
          ))}
        </g>
      )}
      {c === 'AU' && (
        <>
          {bridge(34, 112, 385, 139)}
          <path d="M281 239H692L651 218 363 207Z" fill={ink} />
          {seq(4, (i) => (
            <g transform={'translate(' + (393 + 57 * i) + ' 218) scale(' + (1.1 - 0.1 * i) + ')'}>
              <path fill={pale} d="M-10 0Q-4-73-65-119Q2-119 59-2Z" />
              <path fill={far} d="M2 0Q-8-69-55-111Q11-72 40 0Z" />
              <path fill="#fff1d3" d="M20 0Q43-68 110-61Q74-50 53 0Z" />
            </g>
          ))}
        </>
      )}
      {c === 'GB' && (
        <g fill={ink}>
          {seq(2, (i) => (
            <g transform={'translate(' + (287 + i * 255) + ' 0)'}>
              <path d="M-40 243V132L-31 94-20 128 0 57 20 128 31 94 40 132V243Z" />
              <path fill={pale} d="M-24 223V124H24V223Z" />
              <path d="M-13 229V190Q0 168 13 190V229ZM-5 156V133H5V156Z" />
            </g>
          ))}
          <path stroke={ink} strokeWidth="9" d="M0 210H720M319 134H510" />
          <path
            d="M0 205Q223 200 258 110 M317 110Q418 283 515 110 M571 110Q618 196 740 202"
            stroke={mid}
            fill="none"
            strokeWidth="6"
          />
        </g>
      )}
      {c === 'TH' && (
        <g fill={pale}>
          {seq(3, (i) => (
            <g
              transform={
                'translate(' + (345 + i * 118) + ' 240) scale(' + (i === 1 ? 1 : 0.55) + ')'
              }
            >
              <path d="M-61 0L-31-60 -13-163 0-225 13-163 31-60 61 0Z" />
              {seq(13, (j) => (
                <path
                  d={'M-' + (46 - j * 2.9) + ' ' + (-14 - j * 12) + 'h' + (92 - j * 5.8)}
                  stroke={mid}
                  strokeWidth="5"
                />
              ))}
              <path d="M-8 0L0 -158 12 0Z" fill={hot} />
            </g>
          ))}
        </g>
      )}
      {c === 'CN' && (
        <g transform="translate(442 253)">
          <path fill="#bd3027" d="M-87 0V-68H-60V-117H-38V-158H38V-117H60V-68H87V0Z" />
          {seq(10, (i) => (
            <rect x={i * 17 - 80} y="-51" width="8" height="55" fill={pale} />
          ))}
          {roof(0, -155, 0.72)}
          {roof(0, -113, 0.97)}
          {roof(0, -68, 1.19)}
          <path fill={pale} d="M-111 0H111L160 34H-160Z" />
          <path fill="#f7ac27" d="M-9-175L0-211 9-175Z" />
        </g>
      )}

      {c === 'IT' && (
        <g transform="translate(215 58)" fill={pale}>
          <path d="M0 224V48Q99 -3 239 0V56Q326 42 455 103V222Z" />
          <path fill={hot} d="M0 225V122Q135 46 455 125V222Z" />
          {seq(3, (j) => (
            <g transform={'translate(0 ' + (31 + j * 57) + ')'}>
              {seq(j === 0 ? 7 : 13, (i) => (
                <path
                  fill={ink}
                  transform={'translate(' + i * 34 + ' ' + (10 + Math.pow(i - 5, 2) * 0.72) + ')'}
                  d="M7 38V15A11 13 0 0 1 29 15V38Z"
                />
              ))}
              <path
                fill="none"
                stroke={mid}
                strokeWidth="5"
                d={j ? 'M0 72Q153 29 452 76' : 'M0 70Q86 51 234 53'}
              />
            </g>
          ))}
        </g>
      )}
      {c === 'DE' && (
        <g transform="translate(443 246)" fill={ink}>
          <path d="M-149-134H149L137-104H-137ZM-162 0h324v14h-324ZM-106-136l22-13H84l22 13Z" />
          {seq(6, (i) => (
            <g transform={'translate(' + (i * 49 - 122) + ' 0)'}>
              <path d="M-11 0V-96H-16V-104H16V-96H11V0Z" />
              <path stroke={hot} strokeWidth="4" d="M-7-94V-6" />
            </g>
          ))}
          {seq(4, (i) => (
            <g transform={'translate(' + (i * 17 - 26) + ' -149)'}>
              <path d="M-7 0L-5-24L-12-29L2-39L8-25L7 0Z" />
            </g>
          ))}
          <path d="M0-172V-218M-13-200H13" stroke={ink} strokeWidth="5" />
          <circle cy="-201" r="13" stroke={ink} strokeWidth="4" fill="none" />
        </g>
      )}
      {c === 'MO' && (
        <g transform="translate(425 246)" fill={pale}>
          <path d="M-143 0V-94Q-98-97-80-146H-41L-41-179L0-212L41-179V-146H80Q98-97 143-94V0Z" />
          {seq(3, (i) => (
            <g transform={'translate(0 ' + -i * 49 + ')'}>
              {seq(5 - 2 * Math.max(0, i - 1), (j) => (
                <path
                  transform={'translate(' + (j * 51 - (i < 2 ? 102 : 51)) + ' 0)'}
                  fill={mid}
                  d="M-10-7V-31Q0-53 10-31V-7Z"
                />
              ))}
              <path
                stroke={mid}
                strokeWidth="5"
                d={'M-' + (147 - i * 31) + ' -47h' + (294 - i * 62)}
              />
            </g>
          ))}
          <circle cy="-170" r="11" fill={mid} />
          <path d="M0-200V-230M-8-221H8" stroke={ink} strokeWidth="4" />
          {seq(8, (i) => (
            <path
              d={'M-' + (153 + i * 7) + ' ' + i * 7 + 'h' + (306 + i * 14)}
              stroke={i % 2 ? mid : hot}
              strokeWidth="8"
            />
          ))}
        </g>
      )}
      {c === 'ID' && (
        <g fill={ink}>
          {seq(2, (i) => (
            <g transform={'translate(' + (i ? 531 : 364) + ' 268) scale(' + (i ? 1 : -1) + ' 1)'}>
              <path d="M0 25V-218L16-191 23-164H41V-146H58V-101H75V-77H115V25Z" />
              {seq(8, (k) => (
                <path
                  d={
                    'M-6 ' +
                    (-179 + k * 24) +
                    'l' +
                    (38 + k * 11) +
                    ' -6v14h-' +
                    (38 + k * 11) +
                    'Z'
                  }
                />
              ))}
              <path d="M5-176V-10" stroke={hot} strokeWidth="3" />
            </g>
          ))}
          {tree(214, 260, 1.1)}
          <g transform="translate(795 0) scale(-1 1)">{tree(135, 268, 0.8)}</g>
        </g>
      )}
      {c === 'GE' && (
        <>
          <path fill={ink} d="M130 158L258 112 319 132 418 101 489 154 686 136 720 124V260H136Z" />
          {church(344, 153, 0.69)}
          {seq(17, (i) => house(120 + i * 37, 202 + Math.sin(i * 0.78) * 20, 0.85 + rnd() * 0.38))}
          {seq(13, (i) =>
            house(
              97 + i * 52,
              262 + Math.cos(i) * 17,
              1.22,
              i % 3 ? bottom : far,
              i % 2 ? ink : '#b54524',
            ),
          )}
          {church(554, 239, 1.17)}
        </>
      )}
      {water && <rect y="235" width="720" height="86" fill={'url(#' + n + 'w)'} />}
      {water &&
        seq(85, (i) => (
          <rect
            x={rnd() * 720}
            y={239 + rnd() * 82}
            width={5 + rnd() * 55}
            height={0.8 + rnd() * 2}
            fill={i % 4 ? pale : hot}
            opacity={0.22 + 0.42 * rnd()}
          />
        ))}
      {c === 'MV' && (
        <>
          <path d="M0 228Q130 160 316 227Q151 256 0 243Z" fill={pale} />
          {tree(189, 224, 1.15)}
          {tree(95, 226, 0.84)}
          {seq(5, (i) => (
            <g
              transform={
                'translate(' +
                (317 + i * 93) +
                ' ' +
                (226 - i * 5) +
                ') scale(' +
                (1 - i * 0.06) +
                ')'
              }
            >
              <path d="M-2 6H68M5 0V20M55 0V20" stroke={ink} strokeWidth="5" />
              <path fill={ink} d="M0 7V-36H58V7Z" />
              <path fill="#d58b45" d="M-14-27L23-62H45L72-27Z" />
              <path fill={pale} d="M3-24H53V-3H3Z" />
            </g>
          ))}
          {boat(572, 293, 1)}
        </>
      )}
      {c === 'IS' && (
        <>
          <path fill={ink} d="M-2 144Q126 193 176 180L269 203 347 263H0Z" />
          {seq(9, (i) => (
            <path d={'M' + (126 + i * 81) + ' 262l-75 5 16-33 34 7Z'} fill={i % 2 ? far : pale} />
          ))}
          {house(164, 213, 0.84, hot, ink)}
        </>
      )}
      {c === 'SI' && (
        <>
          <path d="M280 243Q343 211 393 213L432 176 528 203 639 246Z" fill={ink} />
          {church(479, 224, 1.03)}
          {house(406, 225, 0.8)}
          {boat(280, 273, 0.52)}
        </>
      )}
      {c === 'ME' && (
        <>
          <path d="M0 211L164 85 269 159 414 228 566 239 0 305Z" fill={mid} />
          {seq(11, (i) => house(110 + i * 39, 236 + Math.sin(i) * 9, 0.94, pale, hot))}
          {church(340, 222, 0.72)}
          {boat(588, 273, 0.86)}
        </>
      )}
      {c === 'FO' && (
        <>
          <path d="M0 98L168 158 256 98 354 101 434 158 444 260 0 320Z" fill={ink} />
          <path
            d="M0 114L172 153 254 75 301 111 428 142 354 155 236 117 180 204 0 217Z"
            fill="#82a55a"
          />
          <path d="M350 146Q395 145 407 191L420 276 397 279 392 216Z" fill={pale} />
          {seq(4, (i) => house(115 + i * 46, 167 + i * 4, 0.75, hot, ink))}
          <path d="M582 236L616 156 643 138 672 237Z" fill={ink} />
        </>
      )}
      {c === 'HK' && boat(398, 284, 1.87, true)}
      {c === 'FR' && (
        <g>
          {bridge(15, 179, 330, 84)}
          {boat(595, 287, 0.82)}
        </g>
      )}
      {c === 'TH' && (
        <>
          {tree(82, 272, 1.15)}
          {tree(144, 256, 0.82)}
          {boat(347, 284, 0.86, true)}
        </>
      )}
      {c === 'AU' && boat(219, 288, 0.93)}
      {c === 'GB' && boat(394, 281, 0.66, true)}
      {c === 'SG' && <path fill={ink} d="M0 257L277 284 361 320H0ZM641 320L703 284H720V320Z" />}
      {!water && <path fill={ink} d={peaks(319, 49)} />}
      {c !== 'IS' &&
        seq(5, (i) => (
          <path
            fill={ink}
            transform={
              'translate(' +
              (76 + i * 37) +
              ' ' +
              (73 + rnd() * 61) +
              ') scale(' +
              (rnd() * 0.64 + 0.46) +
              ')'
            }
            d="M-19 -6Q-4 -5 0 0Q9 -11 21 -9Q11 -7 0 6Q-5 -1-19-6"
          />
        ))}
    </svg>
  );
}
function Hero({ a }) {
  const c = a.cover;
  return (
    <div
      className="folio"
      onTouchStart={(e) => (a.touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const d = e.changedTouches[0].clientX - a.touch.current;
        if (Math.abs(d) > 45) a.shift(d < 0 ? 1 : -1);
      }}
    >
      <button className="postcard" aria-label={'探索' + shortName(c)} onClick={() => a.open(c)}>
        <div className="paint" key={c}>
          <Poster c={c} />
        </div>
        <div className="grain" />
        <div className="label" key={'title' + c}>
          <b>{trim(shortName(c))}</b>
          <span>{(find(c)?.english || region[c][1]).toUpperCase()}</span>
        </div>
      </button>
      <div className="turn">
        <Icon label="上一张海报" symbol={ChevronLeft} action={() => a.shift(-1)} />
        <Icon label="下一张海报" symbol={ChevronRight} action={() => a.shift(1)} />
      </div>
    </div>
  );
}
import { flushSync } from 'react-dom';
function Gallery({ a }) {
  const [grid, setGrid] = useState(a.modal.kind === 'grid'),
    [i, j] = useState(Math.max(0, posters.indexOf(a.sel || a.cover))),
    c = posters[i],
    ref = useRef(null),
    start = useRef(0),
    turn = (x) => j((n) => (n + x + posters.length) % posters.length);
  useLayoutEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  const scrollTop = useRef(0),
    transition = useRef(null);
  const swap = (idx, toGrid) => {
    const el = ref.current;
    if (!el?.open) return;
    transition.current?.skipTransition();
    if (!toGrid) scrollTop.current = el.scrollTop;
    const focusImage = () =>
      toGrid ? el.querySelector('.art') : el.querySelectorAll('.tile')[idx];
    const change = () => {
      if (!el.open) return;
      flushSync(() => {
        j(idx);
        setGrid(toGrid);
      });
      el.scrollTop = toGrid ? scrollTop.current : 0;
      const active = toGrid
        ? el.querySelectorAll('.sheetgrid button')[idx]
        : el.querySelector('.galleryEnter');
      active?.focus({ preventScroll: true });
      if (toGrid && active) {
        const b = active.getBoundingClientRect(),
          box = el.getBoundingClientRect();
        if (b.top < box.top + 60 || b.bottom > box.bottom - 5)
          el.scrollTop += b.top - box.top - (box.height - b.height) / 2;
      }
    };
    if (reduce() || !document.startViewTransition) {
      const old = el.offsetHeight;
      change();
      if (!reduce()) {
        el.animate([{ height: old + 'px' }, { height: el.offsetHeight + 'px' }], {
          duration: 290,
          easing: 'cubic-bezier(.2,.8,.25,1)',
        });
        el.firstElementChild?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 230 });
      }
      return;
    }
    const first = focusImage();
    if (first) first.style.viewTransitionName = 'selected-print';
    const swapView = document.startViewTransition(() => {
      change();
      const last = toGrid ? el.querySelectorAll('.tile')[idx] : el.querySelector('.art');
      if (last) last.style.viewTransitionName = 'selected-print';
    });
    transition.current = swapView;
    swapView.finished.finally(() => {
      if (transition.current === swapView) {
        transition.current = null;
        for (const item of el.querySelectorAll('.art,.tile')) item.style.viewTransitionName = '';
      }
    });
  };
  return (
    <dialog
      className="gallery"
      aria-label="目的地海报"
      ref={ref}
      onClick={(e) => {
        if (e.target === ref.current) a.close();
      }}
      onCancel={(e) => {
        e.preventDefault();
        a.close();
      }}
      onKeyDown={(e) => {
        if (grid) return;
        if (e.key === 'ArrowRight') turn(1);
        if (e.key === 'ArrowLeft') turn(-1);
      }}
    >
      {grid ? (
        <section className="sheets">
          <header>
            <h2>目的地海报</h2>
            <Icon label="关闭" symbol={X} action={a.close} />
          </header>
          <div className="sheetgrid">
            {posters.map((country, idx) => (
              <button key={country} onClick={() => swap(idx, false)}>
                <div className="tile">
                  <Poster c={country} />
                  <div className="grain" />
                </div>
                <div className="under">
                  <FlagImg code={country} />
                  <b>{region[country][0]}</b>
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <div
          onTouchStart={(e) => (start.current = e.touches[0].clientX)}
          onTouchEnd={(e) => {
            let dx = e.changedTouches[0].clientX - start.current;
            if (Math.abs(dx) > 40) turn(dx < 0 ? 1 : -1);
          }}
        >
          <div className="art">
            <div className="paint" key={c}>
              <Poster c={c} />
            </div>
            <div className="grain" />
            <Icon symbol={X} label="关闭" action={a.close} />
          </div>
          <div className="meta">
            <div key={c}>
              <small>{designs[c][1].toUpperCase()}</small>
              <h2>{designs[c][0]}</h2>
            </div>
            <div className="grow" />
            <Icon label="上一张海报" symbol={ChevronLeft} action={() => turn(-1)} />
            <small>
              {i + 1} / {posters.length}
            </small>
            <Icon label="下一张海报" symbol={ChevronRight} action={() => turn(1)} />
          </div>
          <div className="galleryfoot">
            <button
              className="link galleryEnter"
              onClick={() => {
                a.chooseCover(c);
                a.goCity(cityIndex.get(primaryCity[c]));
              }}
            >
              <FlagImg code={c} /> 探索{region[c][0]} {icon(ArrowRight, 17)}
            </button>
            <button className="back" onClick={() => swap(i, true)}>
              {icon(Layers, 16)}海报集
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

export { posters, Gallery, Hero, designs, Poster, seq };
