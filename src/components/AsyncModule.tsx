import { Component, Suspense, lazy } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { LoadingState } from './Motion';

class ModuleBoundary extends Component<
  {
    children: ReactNode;
    label: string;
  },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="module-feedback" role="alert">
        <p>{this.props.label}加载失败。请检查网络，重新加载页面以重试。</p>
        <div className="account-actions">
          <button className="button secondary" onClick={() => window.location.reload()}>
            重试加载
          </button>
        </div>
      </div>
    );
  }
}

/** Failed ES module URLs are cached by browsers: recovery explicitly reloads the page. */
export function recoverableModule<Props extends object>(
  load: () => Promise<{ default: ComponentType<Props> }>,
  label: string,
  className: string,
) {
  const Module = lazy(
    () =>
      new Promise<{ default: ComponentType<Props> }>((resolve, reject) => {
        const deadline = window.setTimeout(
          () => reject(new Error('Module loading timeout')),
          15000,
        );
        void load()
          .then(resolve, reject)
          .finally(() => window.clearTimeout(deadline));
      }),
  );
  return function AsyncModule(props: Props) {
    return (
      <div className={className} data-module={label}>
        <ModuleBoundary label={label}>
          <Suspense fallback={<LoadingState label={`正在加载${label}…`} />}>
            <Module {...props} />
          </Suspense>
        </ModuleBoundary>
      </div>
    );
  };
}
