import React from 'react';

interface SeerOrbIconProps {
  className?: string;
}

/**
 * Minimal geometric single-color vector logo for seer.
 * A precision crystal sphere with a 4-point foresight star, cradled by an
 * upward-curving arc and horizontal base — pure currentColor, zero gradients.
 */
export const SeerOrbIcon: React.FC<SeerOrbIconProps> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Crystal sphere */}
    <circle
      cx="16"
      cy="12.75"
      r="8.75"
      stroke="currentColor"
      strokeWidth="2.2"
    />
    {/* Crisp 4-point foresight spark inside the sphere */}
    <path
      d="M16 8.1L17.3 11.45L20.65 12.75L17.3 14.05L16 17.4L14.7 14.05L11.35 12.75L14.7 11.45L16 8.1Z"
      fill="currentColor"
    />
    {/* Upward-curving crescent cradle hugging the lower orb */}
    <path
      d="M8.5 21.6C10.5 23.7 13.1 24.9 16 24.9C18.9 24.9 21.5 23.7 23.5 21.6"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
    {/* Minimal flat stand base */}
    <path
      d="M11.2 28.4H20.8"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);
