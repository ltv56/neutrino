import React from 'react';
import { Sun, Moon } from 'lucide-react';
import Tooltip from '@/components/common/Tooltip';
import { SIDEBAR_ICON_BUTTON_CLASS } from '@/constants/sidebar';

interface ThemeToggleProps {
  isDarkMode: boolean;
  onToggleTheme: () => void;
}

const ThemeToggle: React.FC<ThemeToggleProps> = ({ isDarkMode, onToggleTheme }) => {
  const label = isDarkMode ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    <Tooltip content={label} placement="top">
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label={label}
        className={SIDEBAR_ICON_BUTTON_CLASS}
        data-no-drag
      >
        {isDarkMode ? <Sun size={16} /> : <Moon size={16} />}
      </button>
    </Tooltip>
  );
};

export default ThemeToggle;
