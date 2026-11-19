import React from 'react';

const GroupMessage: React.FC<{ text: string }> = ({ text }) => (
  <p className="px-3.5 py-2 text-xs" style={{ color: 'var(--fg-tertiary)' }}>
    {text}
  </p>
);

export default GroupMessage;
