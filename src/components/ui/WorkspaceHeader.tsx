import React from 'react';

export default function WorkspaceHeader({
  children,
}: {
  title?: string;
  description?: string;
  children?: React.ReactNode;
}) {
  if (!children) return null;
  return (
    <header className="workspace-header workspace-header-compact">
      <div className="workspace-header-tools">{children}</div>
    </header>
  );
}
