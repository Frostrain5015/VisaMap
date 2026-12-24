import type { HTMLAttributes } from 'react';
import { CircleAlert, Info } from 'lucide-react';
import { Flag } from './Common';
import type { EvaluatedPath, PolicyBundle } from '../engine/contracts';
export default function MissingCredentialCard({
  path,
  bundle,
  destinationId,
  tourism,
  className,
  ...motion
}: HTMLAttributes<HTMLLIElement> & {
  path: EvaluatedPath;
  bundle: PolicyBundle;
  destinationId: string;
  tourism: boolean;
}) {
  const type = bundle.authorizationTypes.find((t) => t.id === path.requiredAuthorizationTypeIds[0]);
  const requirement = path.credentialRequirement;
  const jurisdiction = bundle.destinations.find((item) => item.id === destinationId);
  const name =
    type && jurisdiction?.parentId === type.destination
      ? type.label
      : (requirement?.name ?? type?.label ?? '所需签证 / 授权');
  return (
    <li
      {...motion}
      className={`credential-visa-block ${className ?? ''}`}
      data-testid="missing-credential"
    >
      <div className="credential-policy-row">
        <Flag code={requirement?.flagCode ?? type?.issuer ?? destinationId} />
        <span className="credential-policy-text">
          <strong>{tourism ? name : (type?.label ?? '所需签证 / 授权')}</strong>
          <span>待录入</span>
        </span>
      </div>
      <p className="credential-check expired">
        <CircleAlert size={14} />
        <span>
          {tourism && requirement
            ? requirement.description
            : '需取得适用于本次入境目的的签证 / 授权。'}
        </span>
      </p>
      {requirement?.applicationMethod && (
        <p className="credential-check stay">
          <Info size={14} />
          <span>{requirement.applicationMethod}</span>
        </p>
      )}
      {path.notes
        .filter((n) => n.target === 'authorization')
        .map((n) => (
          <p className="credential-check stay" key={n.text}>
            <Info size={14} />
            <span>{n.text}</span>
          </p>
        ))}
    </li>
  );
}
