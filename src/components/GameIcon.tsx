import React from 'react';
import { GAME_DATA } from '../data/gameData';

/**
 * Custom crisp industrial FICSIT-style SVG glyphs for Satisfactory machines & items.
 * Usable both as standalone React icons (<MachineIcon />, <ItemIcon />) and directly
 * embedded inside the SVG diagram (<MachineGlyph />, <ItemGlyph />).
 */

export const MachineGlyph: React.FC<{
  machineId: string;
  x?: number;
  y?: number;
  size?: number;
  accent?: string;
}> = ({ machineId, x = 0, y = 0, size = 24, accent = '#f59e0b' }) => {
  const scale = size / 24;
  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      {machineId === 'Build_SmelterMk1_C' && (
        <>
          <rect x="4" y="10" width="16" height="11" rx="2" fill="#1e293b" stroke={accent} strokeWidth="1.5" />
          <path d="M8 10V5l3-2h2l3 2v5" fill="#0f172a" stroke={accent} strokeWidth="1.5" />
          <path d="M9 17c0-2 3-4 3-4s3 2 3 4a3 3 0 0 1-6 0Z" fill="#f97316" />
        </>
      )}
      {machineId === 'Build_FoundryMk1_C' && (
        <>
          <rect x="3" y="9" width="18" height="12" rx="2" fill="#1e293b" stroke={accent} strokeWidth="1.5" />
          <path d="M6 9V4h4v5M14 9V4h4v5" fill="#0f172a" stroke={accent} strokeWidth="1.4" />
          <rect x="7" y="14" width="10" height="4" rx="1" fill="#f97316" />
        </>
      )}
      {machineId === 'Build_ConstructorMk1_C' && (
        <>
          <rect x="3" y="7" width="18" height="14" rx="2" fill="#1e293b" stroke={accent} strokeWidth="1.5" />
          <path d="M7 7V4h10v3" fill="#0f172a" stroke={accent} strokeWidth="1.4" />
          <circle cx="12" cy="14" r="3.5" fill="none" stroke={accent} strokeWidth="1.6" />
          <circle cx="12" cy="14" r="1.2" fill={accent} />
        </>
      )}
      {machineId === 'Build_AssemblerMk1_C' && (
        <>
          <rect x="2.5" y="6" width="19" height="15" rx="2" fill="#1e293b" stroke={accent} strokeWidth="1.5" />
          <circle cx="8.5" cy="13.5" r="2.8" fill="none" stroke={accent} strokeWidth="1.5" />
          <circle cx="15.5" cy="13.5" r="2.8" fill="none" stroke="#38bdf8" strokeWidth="1.5" />
          <line x1="6" y1="6" x2="6" y2="3" stroke={accent} strokeWidth="1.6" />
          <line x1="18" y1="6" x2="18" y2="3" stroke={accent} strokeWidth="1.6" />
        </>
      )}
      {machineId === 'Build_ManufacturerMk1_C' && (
        <>
          <rect x="2" y="5" width="20" height="16" rx="2" fill="#1e293b" stroke={accent} strokeWidth="1.5" />
          <rect x="5" y="9" width="14" height="8" rx="1" fill="#0f172a" stroke="#64748b" strokeWidth="1.2" />
          <circle cx="8.5" cy="13" r="1.4" fill={accent} />
          <circle cx="12" cy="13" r="1.4" fill="#38bdf8" />
          <circle cx="15.5" cy="13" r="1.4" fill="#34d399" />
          <path d="M5 5V3M9.5 5V3M14.5 5V3M19 5V3" stroke={accent} strokeWidth="1.5" />
        </>
      )}
      {machineId === 'Build_OilRefinery_C' && (
        <>
          <rect x="4" y="12" width="16" height="9" rx="1.5" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.5" />
          <rect x="7" y="3" width="4" height="9" rx="1" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.4" />
          <rect x="13" y="6" width="5" height="6" rx="1" fill="#0f172a" stroke={accent} strokeWidth="1.4" />
          <line x1="6" y1="16.5" x2="18" y2="16.5" stroke="#38bdf8" strokeWidth="1.5" />
        </>
      )}
      {machineId === 'Build_Blender_C' && (
        <>
          <rect x="3" y="13" width="18" height="8" rx="2" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.5" />
          <circle cx="12" cy="9" r="5" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.5" />
          <path d="M9.5 9h5M12 6.5v5" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {machineId === 'Build_Packager_C' && (
        <>
          <rect x="4" y="5" width="16" height="16" rx="2" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.5" />
          <path d="M8 10h8v6H8z" fill="#0f172a" stroke={accent} strokeWidth="1.3" />
          <path d="M12 5v5" stroke="#38bdf8" strokeWidth="1.5" />
        </>
      )}
      {machineId === 'Build_GeneratorCoal_C' && (
        <>
          <rect x="3" y="12" width="18" height="9" rx="1.5" fill="#1e293b" stroke="#10b981" strokeWidth="1.5" />
          <rect x="14" y="3" width="4" height="9" rx="1" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.4" />
          <path d="M7.5 14l2-3h-2l2-3" fill="none" stroke="#f59e0b" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="9" cy="16.5" r="2" fill="#38bdf8" />
        </>
      )}
      {machineId === 'Build_GeneratorFuel_C' && (
        <>
          <rect x="4" y="11" width="16" height="10" rx="2" fill="#1e293b" stroke="#10b981" strokeWidth="1.5" />
          <path d="M7 11V5h3v6M14 11V5h3v6" fill="#0f172a" stroke="#f59e0b" strokeWidth="1.4" />
          <path d="M12 13l-2 3h2.5l-1.5 3" fill="none" stroke="#34d399" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {machineId === 'Build_GeneratorNuclear_C' && (
        <>
          <path d="M6 21L8 5h8l2 16H6Z" fill="#1e293b" stroke="#4ade80" strokeWidth="1.5" />
          <circle cx="12" cy="14" r="3" fill="none" stroke="#4ade80" strokeWidth="1.5" />
          <circle cx="12" cy="14" r="1" fill="#4ade80" />
        </>
      )}
      {(machineId === 'Build_HadronCollider_C' ||
        machineId === 'Build_Converter_C' ||
        machineId === 'Build_QuantumEncoder_C') && (
        <>
          <ellipse cx="12" cy="12" rx="9" ry="5" fill="#0f172a" stroke="#c084fc" strokeWidth="1.5" />
          <ellipse cx="12" cy="12" rx="5" ry="9" fill="none" stroke="#38bdf8" strokeWidth="1.4" />
          <circle cx="12" cy="12" r="2.2" fill="#c084fc" />
        </>
      )}
      {(machineId === 'Build_MinerMk1_C' ||
        machineId === 'Build_MinerMk2_C' ||
        machineId === 'Build_MinerMk3_C') && (
        <>
          <rect x="4" y="4" width="16" height="8" rx="1.5" fill="#1e293b" stroke={accent} strokeWidth="1.5" />
          <polygon points="7,12 17,12 12,21" fill="#0f172a" stroke={accent} strokeWidth="1.5" />
          <line x1="9" y1="15" x2="15" y2="15" stroke="#fbbf24" strokeWidth="1.3" />
          <line x1="10.5" y1="18" x2="13.5" y2="18" stroke="#fbbf24" strokeWidth="1.3" />
        </>
      )}
      {machineId === 'Build_WaterPump_C' && (
        <>
          <circle cx="12" cy="12" r="8.5" fill="#0c2d48" stroke="#22d3ee" strokeWidth="1.6" />
          <path d="M12 6.5C12 6.5 8.5 10.5 8.5 13a3.5 3.5 0 0 0 7 0c0-2.5-3.5-6.5-3.5-6.5Z" fill="#22d3ee" fillOpacity="0.45" stroke="#38bdf8" strokeWidth="1.2" />
        </>
      )}
      {machineId === 'Build_OilPump_C' && (
        <>
          <path d="M5 20L10 5h4l5 15" fill="#1e293b" stroke="#a855f7" strokeWidth="1.5" />
          <line x1="4" y1="9" x2="20" y2="6" stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="12" cy="14" r="2.2" fill="#a855f7" />
        </>
      )}
      {![
        'Build_SmelterMk1_C',
        'Build_FoundryMk1_C',
        'Build_ConstructorMk1_C',
        'Build_AssemblerMk1_C',
        'Build_ManufacturerMk1_C',
        'Build_OilRefinery_C',
        'Build_Blender_C',
        'Build_Packager_C',
        'Build_GeneratorCoal_C',
        'Build_GeneratorFuel_C',
        'Build_GeneratorNuclear_C',
        'Build_HadronCollider_C',
        'Build_Converter_C',
        'Build_QuantumEncoder_C',
        'Build_MinerMk1_C',
        'Build_MinerMk2_C',
        'Build_MinerMk3_C',
        'Build_WaterPump_C',
        'Build_OilPump_C',
      ].includes(machineId) && (
        <>
          <rect x="4" y="5" width="16" height="14" rx="2" fill="#1e293b" stroke={accent} strokeWidth="1.5" />
          <circle cx="12" cy="12" r="3" fill={accent} />
        </>
      )}
    </g>
  );
};

export const MachineIcon: React.FC<{
  machineId: string;
  size?: number;
  className?: string;
}> = ({ machineId, size = 20, className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
    <MachineGlyph machineId={machineId} size={24} />
  </svg>
);

function getItemShape(itemId: string): 'fluid' | 'gas' | 'ore' | 'ingot' | 'plate' | 'frame' | 'elevator' | 'electronics' | 'default' {
  const it = GAME_DATA.items[itemId];
  if (!it) return 'default';
  if (it.form === 'liquid') return 'fluid';
  if (it.form === 'gas') return 'gas';
  if (it.isResource) return 'ore';
  if (itemId.includes('SpaceElevator')) return 'elevator';
  if (itemId.includes('Ingot')) return 'ingot';
  if (itemId.includes('Plate') || itemId.includes('Sheet')) return 'plate';
  if (itemId.includes('Frame')) return 'frame';
  if (
    itemId.includes('Computer') ||
    itemId.includes('Circuit') ||
    itemId.includes('Motor') ||
    itemId.includes('Oscillator') ||
    itemId.includes('Control')
  ) {
    return 'electronics';
  }
  return 'default';
}

export const ItemGlyph: React.FC<{
  itemId: string;
  x?: number;
  y?: number;
  size?: number;
}> = ({ itemId, x = 0, y = 0, size = 16 }) => {
  const it = GAME_DATA.items[itemId];
  const color = it?.color || '#f59e0b';
  const shape = getItemShape(itemId);
  const scale = size / 16;

  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      {shape === 'fluid' && (
        <path
          d="M8 1.5C8 1.5 3 7.2 3 10.5a5 5 0 0 0 10 0C13 7.2 8 1.5 8 1.5Z"
          fill={color}
          fillOpacity="0.28"
          stroke={color}
          strokeWidth="1.4"
        />
      )}
      {shape === 'gas' && (
        <>
          <circle cx="6.5" cy="9.5" r="3.5" fill={color} fillOpacity="0.25" stroke={color} strokeWidth="1.3" />
          <circle cx="10.5" cy="8" r="3" fill={color} fillOpacity="0.25" stroke={color} strokeWidth="1.3" />
        </>
      )}
      {shape === 'ore' && (
        <polygon
          points="8,1.5 14,5.5 12.5,13 4,14 2,7"
          fill={color}
          fillOpacity="0.28"
          stroke={color}
          strokeWidth="1.4"
        />
      )}
      {shape === 'ingot' && (
        <polygon
          points="3,11 5.5,5 10.5,5 13,11"
          fill={color}
          fillOpacity="0.32"
          stroke={color}
          strokeWidth="1.4"
        />
      )}
      {shape === 'plate' && (
        <>
          <rect x="2.5" y="3.5" width="11" height="9" rx="1.5" fill={color} fillOpacity="0.25" stroke={color} strokeWidth="1.4" />
          <circle cx="5" cy="6" r="0.8" fill={color} />
          <circle cx="11" cy="6" r="0.8" fill={color} />
          <circle cx="5" cy="10" r="0.8" fill={color} />
          <circle cx="11" cy="10" r="0.8" fill={color} />
        </>
      )}
      {shape === 'frame' && (
        <>
          <rect x="2.5" y="2.5" width="11" height="11" rx="1" fill="none" stroke={color} strokeWidth="1.5" />
          <line x1="2.5" y1="2.5" x2="13.5" y2="13.5" stroke={color} strokeWidth="1.2" />
          <line x1="13.5" y1="2.5" x2="2.5" y2="13.5" stroke={color} strokeWidth="1.2" />
        </>
      )}
      {shape === 'elevator' && (
        <polygon
          points="8,1.5 10,6 14.5,6.5 11,9.5 12,14.5 8,12 4,14.5 5,9.5 1.5,6.5 6,6"
          fill="#f59e0b"
          fillOpacity="0.3"
          stroke="#f59e0b"
          strokeWidth="1.3"
        />
      )}
      {shape === 'electronics' && (
        <>
          <rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.4" />
          <circle cx="8" cy="8" r="2" fill={color} />
        </>
      )}
      {shape === 'default' && (
        <polygon
          points="8,2 13.5,5 13.5,11 8,14 2.5,11 2.5,5"
          fill={color}
          fillOpacity="0.25"
          stroke={color}
          strokeWidth="1.4"
        />
      )}
    </g>
  );
};

export const ItemIcon: React.FC<{
  itemId: string;
  size?: number;
  className?: string;
}> = ({ itemId, size = 16, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" className={className} aria-hidden="true">
    <ItemGlyph itemId={itemId} size={16} />
  </svg>
);
