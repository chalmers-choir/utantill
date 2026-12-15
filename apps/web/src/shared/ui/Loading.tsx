export function Loading({ children = "Loading…" }: { children?: string }) {
  return (
    <div role="status" className="loadingScore">
      <div aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
      {children}
    </div>
  );
}
