import { coverageFor, snapshotFor } from '../destinations';
import type { PassportType } from '../domain';
import { PASSPORT_NAME_BY_TYPE } from '../domain';

export default function TravelDataInfo({ documentType }: { documentType: PassportType }) {
  const travelData = snapshotFor(documentType);
  const dataCoverage = coverageFor(documentType);
  return (
    <div className="about-body travel-data-info" data-testid="travel-data-info">
      <span className="eyebrow">{PASSPORT_NAME_BY_TYPE[documentType]} / DATA SOURCES</span>
      <p>全球目录已接入外部政策快照。覆盖数量代表已有记录，不能代表所有入境条件都已核实。</p>
      <div className="coverage-grid">
        <div>
          <strong>{dataCoverage.baseline}</strong>
          <span>上游基础目的地</span>
        </div>
        <div>
          <strong>{dataCoverage.official}</strong>
          <span>参考外部链接</span>
        </div>
        <div>
          <strong>{dataCoverage.uncovered}</strong>
          <span>目录内尚未覆盖</span>
        </div>
      </div>
      <ul>
        <li>
          {dataCoverage.destinations}{' '}
          个国家/地区和地图区域可搜索；包含属地及特殊区域，不是主权国家数量。
        </li>
        <li>{dataCoverage.community} 条保留外部汇总分类，尚未逐条官方核对。</li>
        {dataCoverage.regional > 0 && (
          <li>
            另有 {dataCoverage.regional}{' '}
            条独立地区例外（济州、富国岛）；不计入国家/地区目录覆盖总数。
          </li>
        )}
        <li>
          {dataCoverage.special} 条专用证件规则另行处理；{dataCoverage.conflict}{' '}
          条细节未确认，地图显示待核对。
        </li>
        <li>政策按当前旅行证件分别查询；已接入的签证路径独立校验，累计停留需结合历史行程。</li>
        <li>
          绿色表示已知免签类别或手动录入签证在日期上匹配。口岸、材料、历史停留及实际获准入境仍需核对。
        </li>
      </ul>
      <div className="data-dates">
        <span>
          上游发布版本 <b>{travelData.sourceVersion}</b>
        </span>
        <span>
          本轮接入 / 抽样核对 <b>{travelData.integratedOn}</b>
        </span>
      </div>
      <p className="muted">
        接入日期不会刷新每条政策的核验日期。它是本地快照，后续政策变化不会自动同步。
      </p>
      <h3>来源与可下载数据</h3>
      <p>
        <a href={travelData.repository} target="_blank" rel="noreferrer">
          {documentType === 'hksar' ? '香港特区护照整理来源（维基）' : 'VisaChecker 开放签证数据集'}
        </a>{' '}
        ·{' '}
        <a href={travelData.licenseUrl} target="_blank" rel="noreferrer">
          {travelData.license}
        </a>
        <br />
        <small>{travelData.attribution}</small>
      </p>
      <p>
        <a href="https://github.com/mledoze/countries" target="_blank" rel="noreferrer">
          mledoze/countries 国家与地区目录
        </a>{' '}
        ·{' '}
        <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">
          ODbL 1.0
        </a>
        <br />
        <small>
          目录作为独立数据库开放下载；标签与部分坐标经本项目调整，几何来自 Natural Earth。
        </small>
      </p>
      <div className="data-downloads">
        <a
          href={
            documentType === 'hksar' ? '/data/hksar-policies.json' : '/data/china-policies.json'
          }
          download
        >
          {PASSPORT_NAME_BY_TYPE[documentType]}政策 JSON
        </a>
        <a href="/data/regional-policies.json" download>
          地区例外 JSON
        </a>
        <a href="/data/destination-catalog.json" download>
          全球目录 JSON
        </a>
        <a
          href={documentType === 'hksar' ? '/data/hksar-provenance.json' : '/data/provenance.json'}
          download
        >
          版本与校验记录
        </a>
      </div>
      <p className="muted">
        示例签证不参与地图校验。未登录的档案保存在当前浏览器，登录后保存到对应账号。
      </p>
    </div>
  );
}
