/**
 * 法律中心三页签视图（用户协议 / 隐私政策 / 来源与许可）：
 * 面向 Tropic 回归线与 Frost ID 账号体系，展示合规条款与开源数据署名。
 */
import { useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import agentLicense from './Lobe-Icons-LICENSE.txt?url&no-inline';
import notoLicense from './Noto-OFL.txt?url';

const DOC_TABS = [
  ['terms', '用户协议'],
  ['privacy', '隐私政策'],
  ['licenses', '来源与许可'],
];

function TermsDoc() {
  return (
    <>
      <h1>Tropic 回归线 用户服务协议</h1>
      <p className="lawMeta">更新日期：2027 年 1 月 2 日　生效日期：2027 年 1 月 2 日</p>

      <div className="lawNotice">
        <p>
          <strong>特别提示：</strong>欢迎使用 <strong>Tropic 回归线</strong>（域名{' '}
          <code>tropic.frostrain.tech</code>
          ，以下简称“本服务”或“我们”）提供的全球及国内旅行地图、出入境规则核对与旅程规划服务。请您在使用前审慎阅读并充分理解本协议全部条款，特别是
          <strong>
            以加粗字体标识的免除或限制责任条款、出入境信息特别说明、用户权利限制及争议解决条款
          </strong>
          。
        </p>
        <p>
          如您未满 18
          周岁，或存在其他不具备与您行为相适应的民事行为能力的情形，请在法定监护人的陪同与指导下阅读本协议，并在取得监护人同意后使用本服务。除非您已充分阅读、理解并接受本协议及《Tropic
          回归线
          隐私政策》的全部内容，否则您无权使用本服务；您登录或使用本服务的行为即视为您已阅读并同意受本协议约束。
        </p>
      </div>

      <h2>一、定义与协议范围</h2>
      <p>
        1. <strong>Tropic 回归线平台</strong>：指由 FrostRain（<code>frostrain.tech</code>）运营的
        Tropic 回归线 Web
        应用及相关后端服务，涵盖世界及中国境内互动地图、出入境条件与累计停留额度核对、出行核对清单（含安全预警、支付与实时汇率、天气预报、热门景点）以及旅程规划与足迹记录功能。
      </p>
      <p>
        2. <strong>Frost ID</strong>：指 <code>frostrain.tech</code>{' '}
        提供的统一身份认证与账号管理体系，用于验证您的登录身份并隔离您在 Tropic
        回归线上的个人云端工作区。
      </p>
      <p>
        3. <strong>协议构成</strong>：本协议包括本协议正文、《Tropic 回归线
        隐私政策》《数据来源与开源许可声明》以及我们日后以合理方式发布或更新的各类功能规则与说明，上述文件均构成本协议不可分割的组成部分，具有同等法律效力。
      </p>

      <h2>二、账号登录与使用规范</h2>
      <p>
        1. 您需通过 <strong>Frost ID</strong>{' '}
        完成身份验证后登录使用本服务的云端同步功能。您应妥善保管您的 Frost ID
        登录凭证并对该账号下的全部操作行为承担责任；因您自身保管不善导致的账号被盗用或数据损失由您自行承担。
      </p>
      <p>
        2. 您的账号仅限您本人正常旅行规划使用，
        <strong>禁止以任何形式赠与、出借、出租、转让、售卖或共享给第三方</strong>
        ，亦不得以批量注册、自动化脚本滥用等非正常方式使用本服务。
      </p>
      <p>
        3. 您可随时前往{' '}
        <a href="https://frostrain.tech/dashboard" target="_blank" rel="noopener noreferrer">
          Frost ID 个人中心
        </a>{' '}
        管理账号安全或申请注销账号。注销后除法律法规明确要求留存的记录外，您在 Tropic
        回归线的云端工作区数据将被删除或匿名化处理；您仍需对注销前使用本服务期间的行为承担相应责任。
      </p>
      <p>
        4.
        若您存在违反法律法规或本协议约定的行为，我们有权在不事先通知的情况下采取限制功能、暂停服务、清空违规内容或终止账号访问等处置措施。
      </p>

      <h2>三、服务内容与出入境信息特别说明</h2>
      <p>
        1. <strong>服务范围</strong>：Tropic
        回归线面向中国大陆身份旅行者提供国内及国际旅行辅助服务，包括目的地地图浏览、基于所选证件与已录入签证的入境路径核对、180
        天滚动窗口等停留额度估算、当地支付生态与实时汇率换算、全球城市天气预报、热门景点收藏以及计划中行程与已走过旅迹管理。我们将根据产品演进不定期优化、调整或下线部分功能。
      </p>
      <p>
        2. <strong>出入境规则、地图着色与安全预警免责（重要）</strong>：
        <strong>
          本服务展示的地图着色、免签或部分免签标识、停留天数上限、累计额度校验、材料核对清单及中国外交部海外安全预警参考，均基于已整理的公开政策资料与您自行填写的证件和行程条件自动生成，仅供行前参考，不构成任何法律意见、签证审批承诺或边境放行保证。
        </strong>
        各国及地区出入境政策、口岸开放状态、直达或过境航线要求、免签临时窗口期以及边检官员现场裁量权均可能随时变动。
        <strong>
          您务必在购票与出发前向目的地及过境地官方移民机关、驻华使领馆及承运航空公司核实最新要求。
        </strong>
        因依赖本服务信息作出的签证申请、购票或出行决策所产生的任何直接或间接后果（包括但不限于拒签、拒绝登机、遣返、行程延误及经济损失），均由您自行承担。
      </p>
      <p>
        3. <strong>天气、汇率、支付及外部办理链接说明</strong>
        ：天气预报、实时参考汇率、当地支付受理情况、景点信息及官方签证或电子入境卡办理跳转链接均来源于公开或第三方渠道，可能存在延迟、误差或临时变更。点击外部链接离开本服务后，您与第三方网站或官方机构之间的任何交互、填报、缴费及隐私处理均适用该第三方条款，本服务不对外部站点的可用性、安全性及准确性作任何保证。
      </p>
      <p>
        4. <strong>用户内容与行为规范</strong>
        ：您在使用本服务过程中填写的自定义信息（包括但不限于行程分组名称、签证备注等）须严格遵守《中华人民共和国网络安全法》等法律法规及公序良俗，不得制作、存储或传播任何危害国家安全、破坏社会稳定、宣扬暴力色情、侮辱诽谤他人、侵犯他人知识产权或合法权益的内容。
      </p>

      <h2>四、知识产权与禁止行为</h2>
      <p>
        1. 除本服务声明采用的第三方开源软件、公开地理数据、旗帜、图标、字体及气象汇率接口外，Tropic
        回归线的软件源代码、界面设计、交互逻辑、视觉版式、原创目的地插画以及 <strong>Tropic</strong>
        、<strong>回归线</strong>{' '}
        标识均归运营方所有，受中华人民共和国著作权法、商标法及相关国际条约保护。未经书面许可，不得复制、改编、传播或用于商业用途。
      </p>
      <p>
        2.
        您在本服务中自行创建的行程、分组、旅迹及收藏数据的合法权益归您所有。为向您提供多端同步、路径渲染与额度校验功能，您授权我们在提供服务所必需的范围内对其进行存储与处理。
      </p>
      <p>
        3.
        未经我们书面许可，您不得对本服务进行反向工程、反编译、恶意抓取或批量爬取规则库与地理瓦片数据，亦不得实施任何干扰服务正常运行、探测未公开接口或危害网络安全的行为。
      </p>

      <h2>五、未成年人保护特别条款</h2>
      <p>
        若您是未满 18
        周岁的未成年人，您应在监护人的陪同、指导下阅读本协议，并在获得监护人明确同意后方可使用本服务。监护人应指导未成年人安全合理地规划出行并审慎保护个人信息；如监护人对被监护人使用本服务有任何疑问，可通过本协议载明的联系方式与我们联系处理。
      </p>

      <h2>六、责任限制与不可抗力</h2>
      <p>
        1.
        本服务按“现状”和“可获得”状态提供。在法律允许的最大范围内，我们不对服务的不中断性、零错误性或满足您的特定出行目的作出明示或默示担保。
      </p>
      <p>
        2.
        因不可抗力（包括但不限于自然灾害、战争、疫情、政府行为、政策突变、电信运营商故障、上游公开数据接口中断、大规模网络攻击等）导致本服务中断、数据延迟或无法正常使用的，我们将尽力及时修复，但在法律允许范围内免于承担由此产生的赔偿责任。
      </p>
      <p>
        3.
        如因业务调整需要终止运营本服务，我们将提前以站内公告等合理方式通知您，并依法对所持有的用户数据进行删除或匿名化处理。
      </p>

      <h2>七、协议变更、法律适用与争议解决</h2>
      <p>
        1.
        我们可能根据法律法规变化或产品功能调整修订本协议，并在本页面更新生效日期或以站内提示通知您。若您不同意修订后的条款，应立即停止使用本服务；继续使用即视为接受更新后的协议。
      </p>
      <p>
        2. 本协议的订立、效力、解释、履行与争议解决均适用<strong>中华人民共和国法律</strong>
        （不含冲突法规则）。因本协议或使用本服务产生的任何争议，双方应首先友好协商解决；协商不成的，任何一方均有权向运营方所在地有管辖权的人民法院提起诉讼。
      </p>
      <p>
        3. 如您对本协议有任何疑问、意见或投诉建议，请通过邮箱{' '}
        <a href="mailto:privacy@frostrain.tech">privacy@frostrain.tech</a> 或{' '}
        <a href="https://frostrain.tech/dashboard" target="_blank" rel="noopener noreferrer">
          Frost ID 个人中心
        </a>{' '}
        联系我们。
      </p>
    </>
  );
}

function PrivacyDoc() {
  return (
    <>
      <h1>Tropic 回归线 隐私政策</h1>
      <p className="lawMeta">更新日期：2027 年 1 月 2 日　生效日期：2027 年 1 月 2 日</p>

      <div className="lawNotice">
        <p>
          <strong>引言：</strong>Tropic
          回归线（以下简称“我们”）深知个人信息对您的重要性，严格遵守《中华人民共和国网络安全法》《中华人民共和国个人信息保护法》《中华人民共和国数据安全法》及《信息安全技术
          个人信息安全规范》等法律法规，遵循合法、正当、必要和诚信原则处理与保护您的个人信息。
        </p>
        <p>
          本政策旨在以清晰、诚实、不夸大的方式说明我们在您访问、登录和使用{' '}
          <strong>Tropic 回归线</strong>（<code>tropic.frostrain.tech</code>
          ）期间如何收集、存储、使用和保护您的信息，以及您享有的权利。
          <strong>与您权益存在重大关系的条款已以加粗形式提示，请您重点查阅。</strong>
        </p>
      </div>

      <h2>一、我们如何收集和使用您的个人信息</h2>
      <p>
        我们坚持<strong>最小必要</strong>
        原则，仅在实现您主动使用的产品功能所必需的范围内处理以下信息：
      </p>
      <p>
        1. <strong>账号认证与身份隔离（Frost ID）</strong>：您通过 Frost ID 登录时，认证流程由{' '}
        <code>frostrain.tech</code> 完成。Tropic
        回归线服务端仅接收并保存与您的账号对应的主体标识符（Subject
        ID）及必要的会话令牌，用于关联和隔离您的个人云端工作区，
        <strong>本服务不直接收集或存储您的登录密码</strong>。
      </p>
      <p>
        2. <strong>证件类型、有效期与已有签证配置</strong>
        ：为向您准确计算各国及地区的入境条件和累计停留天数，我们会保存您主动勾选的所持证件类型（居民身份证、中国护照、港澳通行证）、填写的证件有效期以及手动录入的已有签证信息（签证类别、生效与截止日期、入境次数及单次停留天数）。
        <strong>
          我们不会收集您的真实姓名、身份证号码、护照号码、签证号、证件扫描件或任何生物识别信息。
        </strong>
      </p>
      <p>
        3. <strong>常住地、行程、旅迹、收藏与出行偏好</strong>
        ：当您主动设置常住地城市、添加或编辑计划中行程与分组、补录或归档已走过旅迹、收藏感兴趣景点、勾选已配备支付工具或调整站内提醒开关时，上述数据将保存至您的云端账号工作区，以实现跨设备同步、地图航线绘制及申根等累计停留窗口自动校验。其中，常住地、历史旅迹与计划行程涉及您的
        <strong>行踪轨迹类信息</strong>，仅在您主动录入时收集并仅对您本人可见，不提供公开社区展示。
      </p>
      <p>
        4. <strong>天气预报、实时汇率与地图浏览</strong>：
      </p>
      <ul className="lawList">
        <li>
          <strong>城市天气</strong>：当您查看目的地天气时，后端采集服务仅向 Open-Meteo
          发送该城市的经纬度坐标以拉取公共气象预报并缓存，
          <strong>不发送任何可识别您个人身份的信息</strong>。
        </li>
        <li>
          <strong>实时汇率</strong>
          ：后端服务定时拉取公共汇率行情并全站共享缓存，汇率计算器全部在您的浏览器本地实时计算，不上传您输入的金额。
        </li>
        <li>
          <strong>地图与街道瓦片</strong>：基础地图与街道矢量瓦片由本站本地 PMTiles
          档案直出或经同源服务端代理并缓存，避免第三方瓦片服务直接追踪您的浏览器请求。
        </li>
      </ul>
      <p>
        5. <strong>站内出发提醒</strong>
        ：仅在您于个人中心主动开启“出发前一天站内提醒”开关后，通知服务才会读取您的匿名账号标识与近期计划出发日期，用于在您打开应用时展示站内提醒。关闭该开关即停止生成提醒。
      </p>
      <p>
        6. <strong>服务安全运行日志</strong>
        ：为保障系统稳定运行、防范恶意攻击与排查技术故障，我们的服务器会自动记录常规网络访问日志（包括访问时间、IP
        地址、请求路径、响应状态码及浏览器
        User-Agent），并在安全审计所需的合理期限后定期清理，不用于用户画像或商业营销。
      </p>
      <p>
        7. <strong>零多余终端权限声明</strong>：Tropic 回归线为纯浏览器 Web 应用，
        <strong>
          不索取您的相册、相机、通讯录、麦克风、蓝牙、剪切板、应用列表或后台持续 GPS 定位权限
        </strong>
        。
      </p>
      <p>
        8. <strong>依法无需征得授权同意的例外情形</strong>
        ：根据《个人信息保护法》等相关法律规定，在履行法定职责或法定义务所必需、应对突发公共卫生事件或紧急情况下保护自然人生命健康和财产安全所必需、依照规定在合理范围内处理已合法公开的个人信息等法定情形下，我们可在不事先征得同意的情况下处理必要信息。
      </p>

      <h2>二、我们如何共享、转让、公开披露您的个人信息</h2>
      <p>
        1. <strong>严格限制对外共享</strong>：
        <strong>
          我们不会向任何广告平台、数据经纪商或无关第三方出售、出租或共享您的个人信息，亦不开展跨站广告追踪或个性化广告推荐。
        </strong>
        仅在提供本服务所必需的技术环节与以下外部服务交互：
      </p>
      <div className="lawTableWrap">
        <table className="lawTable">
          <thead>
            <tr>
              <th>服务方</th>
              <th>使用场景</th>
              <th>传输信息范围</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Frost ID（frostrain.tech）</td>
              <td>统一登录鉴权与账号管理</td>
              <td>登录认证票据、账号主体标识</td>
            </tr>
            <tr>
              <td>Open-Meteo</td>
              <td>目的地城市天气预报（服务端代查）</td>
              <td>目标城市公开经纬度（不含用户身份）</td>
            </tr>
            <tr>
              <td>公共汇率数据源</td>
              <td>实时参考汇率（服务端定时缓存）</td>
              <td>无用户数据</td>
            </tr>
            <tr>
              <td>Protomaps / CARTO / OpenFreeMap</td>
              <td>本地瓦片缺失时的同源代理容灾</td>
              <td>地图瓦片网格编号（不含用户身份）</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        2. <strong>转让</strong>
        ：除非获得您的明示同意，我们不会将您的个人信息控制权转让给任何第三方。如未来发生主体合并、分立或业务重组涉及数据移交，我们将提前告知您接收方名称与联系方式，并要求新的持有方继续受本政策约束。
      </p>
      <p>
        3. <strong>公开披露</strong>：您的常住地、证件配置、签证、行程与旅迹默认为
        <strong>完全私密</strong>
        。除获得您的单独明示同意或法律法规、司法与行政机关依法强制要求外，我们不会公开披露您的任何个人信息。
      </p>

      <h2>三、我们如何存储和保护您的个人信息</h2>
      <p>
        1. <strong>存储地点</strong>：您在 Tropic 回归线中保存的云端工作区数据存储于
        <strong>中华人民共和国境内的云服务器</strong>
        （阿里云杭州地域数据库），我们不会主动将您的个人行程与证件配置数据传输至境外。
      </p>
      <p>
        2. <strong>存储期限</strong>
        ：我们仅在您使用本服务期间及法律法规要求的必要期限内保留您的个人信息。在您主动删除单条记录、注销账号或我们停止运营本服务时，我们将及时删除相应数据或进行不可逆的匿名化处理。
      </p>
      <p>
        3. <strong>安全保护措施</strong>：我们采取全站 HTTPS / TLS 加密传输、HttpOnly
        安全会话凭证、按账号主体严格隔离的数据访问控制、数据库备份与安全漏洞监控等技术与管理措施，尽力防范信息泄露、损毁或未经授权的访问。如不幸发生个人信息安全事件，我们将按照应急预案及时处置，并依法以站内公告或邮件等方式向您告知事件情况与应对建议。
      </p>

      <h2>四、您如何管理您的个人信息与注销账号</h2>
      <p>我们为您提供便捷的自助管理方式，您可以随时访问、更正或删除您的个人信息：</p>
      <ul className="lawList">
        <li>
          <strong>常住地、证件与支付偏好</strong>：通过【个人中心 →
          我的信息】随时修改常住地城市、调整所持证件及有效期、增删已有签证或更新支付工具列表。
        </li>
        <li>
          <strong>行程、旅迹与收藏</strong>
          ：通过【旅程】随时编辑、重排、移除计划中行程或删除已走过旅迹；通过【探索】随时取消已收藏的景点。
        </li>
        <li>
          <strong>站内提醒</strong>：通过【个人中心 → 出发前一天站内提醒】随时开启或关闭。
        </li>
        <li>
          <strong>账号管理与注销</strong>：您可通过【个人中心 → 管理 Frost ID】跳转至{' '}
          <a href="https://frostrain.tech/dashboard" target="_blank" rel="noopener noreferrer">
            frostrain.tech/dashboard
          </a>{' '}
          管理您的账号资料、安全设置或申请注销账号；如您希望单独清除 Tropic
          回归线工作区全部云端数据，亦可发送邮件至{' '}
          <a href="mailto:privacy@frostrain.tech">privacy@frostrain.tech</a>，我们将在核验您的身份后{' '}
          <strong>15 个工作日内</strong>完成处理并回复。
        </li>
      </ul>

      <h2>五、Cookie 与本地存储技术</h2>
      <p>
        为维持您的登录会话与界面基础运行，本服务仅在您的浏览器中写入必要的安全会话 Cookie
        及静态资源缓存，不植入第三方广告 Cookie。您可通过浏览器设置清除或禁用 Cookie，但禁用核心会话
        Cookie 将导致您无法保持登录状态或同步云端工作区。
      </p>

      <h2>六、第三方网站与服务链接的特别说明</h2>
      <p>
        本服务在入境核对清单、出境预警与数据署名中提供了前往各国官方移民局网站、电子入境卡填报入口（如
        SG Arrival Card、TDAC、MDAC、eTravel 等）及中国领事服务网的外部跳转链接。
        <strong>
          本隐私政策仅适用于 Tropic 回归线自身处理的信息，不适用于任何第三方网站或机构。
        </strong>
        您在外部页面提交的个人身份及签证申请信息受该外部机构隐私政策约束，请务必仔细核实网址真实性与隐私条款。
      </p>

      <h2>七、未成年人保护</h2>
      <p>
        <strong>
          若您为未满 18 周岁的未成年人（特别是未满 14
          周岁的儿童），请在父母或其他监护人的陪同与指导下阅读本政策，并在征得监护人同意后再使用本服务。
        </strong>
        我们不会在明知未获监护人同意的情况下主动收集儿童个人信息；如监护人发现未成年人在未经同意的情况下使用了本服务并留存了相关信息，请随时联系我们，我们将核实后尽快删除。
      </p>

      <h2>八、政策更新与联系我们</h2>
      <p>
        1.
        我们可能适时修订本隐私政策，更新后的版本将在本页面标注最新生效日期并生效；未经您明确同意，我们不会削减您依据当前生效政策所享有的权利。
      </p>
      <p>
        2. 如您对本隐私政策或个人信息保护有任何疑问、意见、投诉或数据删除请求，请通过电子邮箱{' '}
        <a href="mailto:privacy@frostrain.tech">privacy@frostrain.tech</a>{' '}
        联系我们，我们将在验证您的身份后 <strong>15 个工作日内</strong>
        予以核查并答复。如您对处理结果不满意，也可向相关监管部门反映或依法向有管辖权的人民法院提起诉讼。
      </p>
    </>
  );
}

function LicensesDoc() {
  return (
    <>
      <h1>数据来源与开源许可</h1>
      <p className="lawMeta">更新日期：2027 年 1 月 2 日</p>

      <h2>出入境规则与安全参考</h2>
      <p>
        各国及地区出入境政策与免签条件整理自对应国家/地区移民局、外交部及驻华使领馆公开资料；出境安全风险等级参考{' '}
        <a href="https://cs.mfa.gov.cn/" target="_blank" rel="noopener noreferrer">
          中国外交部领事服务网
        </a>
        公开发布的安全提醒。具体政策请以出行前官方最新公告为准。
      </p>

      <h2>地理边界与城市目录</h2>
      <ul className="lawList">
        <li>
          <strong>世界国家与地区边界</strong>：采用{' '}
          <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">
            Natural Earth
          </a>{' '}
          公共领域地理数据及项目整理的部分地区边界，并结合中国行政区划公开边界数据提供多比例尺省市展示。
        </li>
        <li>
          <strong>全球城市目录</strong>：改编自{' '}
          <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">
            GeoNames cities500
          </a>
          ，遵循{' '}
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            target="_blank"
            rel="noopener noreferrer"
          >
            CC BY 4.0
          </a>{' '}
          许可协议。
        </li>
      </ul>

      <h2>街道矢量地图</h2>
      <p>
        高比例尺街道底图采用矢量瓦片格式，由本站本地{' '}
        <a href="https://protomaps.com/" target="_blank" rel="noopener noreferrer">
          Protomaps
        </a>{' '}
        PMTiles 档案直出，并提供多源同源代理容灾（Protomaps / CARTO /
        OpenFreeMap）。底图道路与地理要素数据来自{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
          OpenStreetMap 贡献者
        </a>
        ，遵循开放数据库许可（ODbL 1.0）。
      </p>

      <h2>气象与汇率数据</h2>
      <ul className="lawList">
        <li>
          <strong>全球城市天气预报</strong>：由{' '}
          <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
            Open-Meteo
          </a>{' '}
          提供，经服务端定时缓存并展示。
        </li>
        <li>
          <strong>参考汇率</strong>
          ：来源于公开外汇参考汇率接口，仅供行前预算换算，实际结算汇率以发卡机构或兑换网点为准。
        </li>
      </ul>

      <h2>图标、旗帜、插画与字体</h2>
      <ul className="lawList">
        <li>
          <strong>国家与地区旗帜</strong>：来自 flag-icons（MIT License）。
        </li>
        <li>
          <strong>界面图标</strong>：来自{' '}
          <a href="https://lucide.dev/" target="_blank" rel="noopener noreferrer">
            Lucide
          </a>{' '}
          （ISC License）。
        </li>
        <li>
          <strong>Agent 应用图标</strong> 选自{' '}
          <a href="https://icons.lobehub.com/svg" target="_blank" rel="noopener noreferrer">
            Lobe Icons
          </a>
          （
          <a href={agentLicense} target="_blank" rel="noopener noreferrer">
            MIT License
          </a>
          ），商标归各自权利人所有。
        </li>
        <li>
          <strong>证件封面示意</strong>：改编自 Wikimedia Commons 公开素材，具体署名见项目源码清单。
        </li>
        <li>
          <strong>字体</strong>：使用 Archivo 与 Noto Sans SC / TC 字体，均遵循{' '}
          <a href={notoLicense} target="_blank" rel="noopener noreferrer">
            SIL Open Font License 1.1
          </a>
          。
        </li>
      </ul>
    </>
  );
}

function Legal({ close, initialTab = 'terms' }) {
  const [tab, setTab] = useState(DOC_TABS.some(([k]) => k === initialTab) ? initialTab : 'terms');
  const scroller = useRef(null);

  const switchTab = (next) => {
    setTab(next);
    if (scroller.current) scroller.current.scrollTop = 0;
  };

  return (
    <main className="law" ref={scroller}>
      <div className="lawBar">
        <div className="lawBarInner">
          <button type="button" className="back" onClick={close}>
            <ArrowLeft size={18} strokeWidth={1.8} aria-hidden="true" />
            返回
          </button>
          <nav className="lawTabs" aria-label="法律文档目录">
            {DOC_TABS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={tab === id ? 'lawTab on' : 'lawTab'}
                aria-pressed={tab === id}
                onClick={() => switchTab(id)}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>
      </div>
      <article>
        {tab === 'privacy' ? <PrivacyDoc /> : tab === 'licenses' ? <LicensesDoc /> : <TermsDoc />}
      </article>
    </main>
  );
}

export { Legal };
