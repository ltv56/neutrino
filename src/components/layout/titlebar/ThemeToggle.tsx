import React from 'react';
import { Sun, Moon } from 'lucide-react';
import Tooltip from '@/components/common/Tooltip';
import { SIDEBAR_ICON_BUTTON_CLASS } from '@/constants/sidebar';

interface ThemeToggleProps {
  isDarkMode: boolean;
  onToggleTheme: () => void;
}

// The icon shown is the theme you would switch to.
const ICON_CLASS = 'col-start-1 row-start-1 transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none';
const SHOWN: React.CSSProperties = { opacity: 1, transform: 'rotate(0deg) scale(1)' };
const HIDDEN_SUN: React.CSSProperties = { opacity: 0, transform: 'rotate(-90deg) scale(0.6)' };
const HIDDEN_MOON: React.CSSProperties = { opacity: 0, transform: 'rotate(90deg) scale(0.6)' };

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
        {/* Both icons stay mounted so the swap can turn and cross-fade. */}
        <span className="relative grid h-4 w-4 place-items-center">
          <Sun size={16} className={ICON_CLASS} style={isDarkMode ? SHOWN : HIDDEN_SUN} />
          <Moon size={16} className={ICON_CLASS} style={isDarkMode ? HIDDEN_MOON : SHOWN} />
        </span>
      </button>
    </Tooltip>
  );
};

export default ThemeToggle;
