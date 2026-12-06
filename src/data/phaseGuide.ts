import type { LocalizedText } from '../types/game';

export interface PhasePriorityItem {
  itemId: string;
  scale: 'high' | 'medium' | 'mall';
  recommendedRate: number;
  note: LocalizedText;
}

export interface PhaseTopAlternate {
  recipeId: string;
  impact: 'S' | 'A';
  reason: LocalizedText;
}

export interface SpaceElevatorGoal {
  itemId: string;
  totalRequired: number;
  suggestedRate: number;
}

export interface PhaseGuideInfo {
  phase: 1 | 2 | 3 | 4 | 5;
  tiers: string;
  title: LocalizedText;
  summary: LocalizedText;
  powerMilestone: LocalizedText;
  powerPreset?: { recipeId: string; targetMW: number };
  elevatorGoals: SpaceElevatorGoal[];
  priorities: PhasePriorityItem[];
  topAlternates: PhaseTopAlternate[];
}

export const PHASE_GUIDES: PhaseGuideInfo[] = [
  {
    phase: 1,
    tiers: 'Tier 0 – 2',
    title: { en: 'Phase 1 — Distribution Platform', 'pt-BR': 'Fase 1 — Plataforma de Distribuição' },
    summary: {
      en: 'Automate basic iron, copper, and concrete, unlock Assemblers & Belt Mk.2, and push to Coal Power quickly so you stop hand-feeding Biomass.',
      'pt-BR': 'Automatize ferro, cobre e concreto básicos, libere Montadoras (Assembler) e Esteira Mk.2 e corra para Energia a Carvão para parar de abastecer Biomassa na mão.',
    },
    powerMilestone: {
      en: 'Solid Biofuel (~150–300 MW) until Coal Power in Tier 3.',
      'pt-BR': 'Biocombustível Sólido (~150–300 MW) até liberar Energia a Carvão no Tier 3.',
    },
    elevatorGoals: [
      { itemId: 'Desc_SpaceElevatorPart_1_C', totalRequired: 50, suggestedRate: 4 },
    ],
    priorities: [
      {
        itemId: 'Desc_IronPlateReinforced_C',
        scale: 'high',
        recommendedRate: 10,
        note: { en: 'Core bottleneck for Belt Mk.2, machines, and Modular Frames.', 'pt-BR': 'Principal gargalo para Esteira Mk.2, máquinas e Armações Modulares.' },
      },
      {
        itemId: 'Desc_Rotor_C',
        scale: 'high',
        recommendedRate: 10,
        note: { en: 'Needed for Smart Plating, Coal Generators, and later Motors.', 'pt-BR': 'Usado em Chapa Avançada, Geradores a Carvão e depois Motores.' },
      },
      {
        itemId: 'Desc_ModularFrame_C',
        scale: 'medium',
        recommendedRate: 6,
        note: { en: 'Building material & required for Versatile Framework in Phase 2.', 'pt-BR': 'Material de construção e base para Estrutura Versátil na Fase 2.' },
      },
      {
        itemId: 'Desc_Cement_C',
        scale: 'mall',
        recommendedRate: 90,
        note: { en: 'Foundations everywhere — feed straight into storage / Dimensional Depot.', 'pt-BR': 'Fundações o tempo todo — mande direto para armazenamento / Depósito Dimensional.' },
      },
    ],
    topAlternates: [
      {
        recipeId: 'Recipe_Alternate_Screw_C',
        impact: 'S',
        reason: { en: 'Cast Screw removes the entire Iron Rod step for Screws — huge early-game simplification.', 'pt-BR': 'Parafuso Fundido (Cast Screw) elimina a etapa de Barras de Ferro — simplificação gigante no início.' },
      },
      {
        recipeId: 'Recipe_Alternate_ReinforcedIronPlate_2_C',
        impact: 'S',
        reason: { en: 'Stitched Iron Plate eliminates Screws completely using Iron Plate + Wire.', 'pt-BR': 'Chapa de Ferro Costurada elimina Parafusos usando Chapa + Fio.' },
      },
      {
        recipeId: 'Recipe_Alternate_Wire_1_C',
        impact: 'A',
        reason: { en: 'Iron Wire lets you make Wire & Cable from abundant Iron instead of Copper.', 'pt-BR': 'Fio de Ferro permite produzir Fio e Cabo só com Ferro abundante.' },
      },
    ],
  },
  {
    phase: 2,
    tiers: 'Tier 3 – 4',
    title: { en: 'Phase 2 — Construction Dock', 'pt-BR': 'Fase 2 — Doca de Construção' },
    summary: {
      en: 'First permanent power grid (Coal Power), Steel production (Beams & Pipes), Blueprint Designer Mk.1, Belt Mk.3 (270/min) and Miner Mk.2.',
      'pt-BR': 'Primeira rede elétrica 100% automatizada (Carvão), produção de Aço (Vigas e Tubos), Projetor de Blueprints Mk.1, Esteira Mk.3 (270/min) e Mineradora Mk.2.',
    },
    powerMilestone: {
      en: 'Build a 1200 MW Coal Plant (16× Coal Generators = 240 Coal/min + 720 m³/min Water).',
      'pt-BR': 'Monte uma Usina a Carvão de 1200 MW (16× Geradores = 240 Carvão/min + 720 m³/min Água).',
    },
    powerPreset: { recipeId: 'Power_Build_GeneratorCoal_C_Desc_Coal_C', targetMW: 1200 },
    elevatorGoals: [
      { itemId: 'Desc_SpaceElevatorPart_1_C', totalRequired: 1000, suggestedRate: 10 },
      { itemId: 'Desc_SpaceElevatorPart_2_C', totalRequired: 1000, suggestedRate: 10 },
      { itemId: 'Desc_SpaceElevatorPart_3_C', totalRequired: 100, suggestedRate: 5 },
    ],
    priorities: [
      {
        itemId: 'Desc_SteelPlate_C',
        scale: 'high',
        recommendedRate: 60,
        note: { en: 'Essential for Belt Mk.3, Versatile Framework, and Encased Industrial Beams.', 'pt-BR': 'Essencial para Esteira Mk.3, Estrutura Versátil e Vigas Industriais Revestidas.' },
      },
      {
        itemId: 'Desc_SteelPipe_C',
        scale: 'high',
        recommendedRate: 90,
        note: { en: 'Backbone of Stators, Motors, Heavy Modular Frames, and Hypertubes.', 'pt-BR': 'Base para Estatores, Motores, Armações Pesadas e Hipertubos.' },
      },
      {
        itemId: 'Desc_SteelPlateReinforced_C',
        scale: 'medium',
        recommendedRate: 15,
        note: { en: 'Needed for Belt Mk.4 in Phase 3 and Heavy Modular Frames.', 'pt-BR': 'Necessário para Esteira Mk.4 na Fase 3 e Armações Modulares Pesadas.' },
      },
      {
        itemId: 'Desc_Motor_C',
        scale: 'high',
        recommendedRate: 10,
        note: { en: 'Unlocks Oil Refineries, Fuel Generators, and feeds late-game chains.', 'pt-BR': 'Usado em Refinarias, Geradores a Combustível e cadeias avançadas.' },
      },
    ],
    topAlternates: [
      {
        recipeId: 'Recipe_Alternate_IngotSteel_1_C',
        impact: 'S',
        reason: { en: 'Solid Steel Ingot gives +50% more Steel per Coal/Iron using Iron Ingots.', 'pt-BR': 'Lingote de Aço Sólido dá +50% mais Aço por minério usando Lingotes de Ferro.' },
      },
      {
        recipeId: 'Recipe_Alternate_EncasedIndustrialBeam_C',
        impact: 'S',
        reason: { en: 'Encased Industrial Pipe uses Steel Pipes instead of Beams — huge steel savings.', 'pt-BR': 'Tubo Industrial Revestido usa Tubos no lugar de Vigas — enorme economia de aço.' },
      },
      {
        recipeId: 'Recipe_Alternate_Rotor_C',
        impact: 'A',
        reason: { en: 'Steel Rotor uses Steel Pipe + Wire (exact same inputs as Stator → super clean Motor factory!).', 'pt-BR': 'Rotor de Aço usa Tubo de Aço + Fio (mesmas entradas do Estator → fábrica de Motor super limpa!).' },
      },
    ],
  },
  {
    phase: 3,
    tiers: 'Tier 5 – 6',
    title: { en: 'Phase 3 — Main Assembly', 'pt-BR': 'Fase 3 — Montagem Principal' },
    summary: {
      en: 'Oil refining (Plastic, Rubber, Fuel Power), Trains, Manufacturers, Heavy Modular Frames, Computers, and Pipe Mk.2 (600 m³/min).',
      'pt-BR': 'Refino de Petróleo (Plástico, Borracha, Energia a Combustível), Trens, Fabricantes (Manufacturer), Armações Modulares Pesadas, Computadores e Cano Mk.2 (600 m³/min).',
    },
    powerMilestone: {
      en: 'Scale to 5,000–10,000 MW with Fuel / Turbofuel Generators (250 MW each in 1.0+).',
      'pt-BR': 'Escale para 5.000–10.000 MW com Geradores a Combustível / Turbofuel (250 MW cada no 1.0+).',
    },
    powerPreset: { recipeId: 'Power_Build_GeneratorFuel_C_Desc_LiquidFuel_C', targetMW: 5000 },
    elevatorGoals: [
      { itemId: 'Desc_SpaceElevatorPart_2_C', totalRequired: 2500, suggestedRate: 15 },
      { itemId: 'Desc_SpaceElevatorPart_4_C', totalRequired: 500, suggestedRate: 5 },
      { itemId: 'Desc_SpaceElevatorPart_5_C', totalRequired: 100, suggestedRate: 2.5 },
    ],
    priorities: [
      {
        itemId: 'Desc_Plastic_C',
        scale: 'high',
        recommendedRate: 180,
        note: { en: 'Feeds Circuit Boards, Computers, and modular electronics.', 'pt-BR': 'Alimenta Placas de Circuito, Computadores e eletrônica modular.' },
      },
      {
        itemId: 'Desc_Rubber_C',
        scale: 'high',
        recommendedRate: 120,
        note: { en: 'Crucial for Modular Engines, Computers, and Recycled Plastic loops.', 'pt-BR': 'Crucial para Motores Modulares, Computadores e loops de Plástico Reciclado.' },
      },
      {
        itemId: 'Desc_ModularFrameHeavy_C',
        scale: 'high',
        recommendedRate: 10,
        note: { en: 'Major Phase 3 milestone — automate solidly before Aluminum.', 'pt-BR': 'Grande marco da Fase 3 — automatize bem antes do Alumínio.' },
      },
      {
        itemId: 'Desc_Computer_C',
        scale: 'high',
        recommendedRate: 10,
        note: { en: 'Unlocks Trains, Fuel Generators, Adaptive Control Units, and Phase 4 tech.', 'pt-BR': 'Libera Trens, Unidades de Controle Adaptativo e tecnologias da Fase 4.' },
      },
    ],
    topAlternates: [
      {
        recipeId: 'Recipe_Alternate_HeavyOilResidue_C',
        impact: 'S',
        reason: { en: 'Heavy Oil Residue multiplies Oil → Fuel/Plastic/Rubber yield dramatically (up to 3×).', 'pt-BR': 'Resíduo de Óleo Pesado multiplica o rendimento de Petróleo em até 3× para Fuel/Plástico/Borracha.' },
      },
      {
        recipeId: 'Recipe_Alternate_ModularFrameHeavy_C',
        impact: 'S',
        reason: { en: 'Heavy Encased Frame removes Screws completely and boosts efficiency.', 'pt-BR': 'Armação Pesada Revestida elimina todos os Parafusos e economiza aço.' },
      },
      {
        recipeId: 'Recipe_Alternate_Computer_1_C',
        impact: 'A',
        reason: { en: 'Caterium Computer cuts inputs to 3 items and removes Plastic/Screws.', 'pt-BR': 'Computador de Catério simplifica para 3 entradas e corta Plástico/Parafusos.' },
      },
    ],
  },
  {
    phase: 4,
    tiers: 'Tier 7 – 8',
    title: { en: 'Phase 4 — Propulsion', 'pt-BR': 'Fase 4 — Propulsão' },
    summary: {
      en: 'Aluminum (with Water recycling!), Blenders, Belt Mk.5 (780/min), Drones, Rocket Fuel or Nuclear Power, Radio Control Units & Fused Modular Frames.',
      'pt-BR': 'Alumínio (com reciclagem de Água!), Misturadores (Blender), Esteira Mk.5 (780/min), Drones, Rocket Fuel ou Energia Nuclear, RCUs e Armações Modulares Fundidas.',
    },
    powerMilestone: {
      en: 'Scale to 20,000+ MW via Diluted/Nitro Rocket Fuel or Nuclear Power (2500 MW/plant).',
      'pt-BR': 'Escale para 20.000+ MW com Rocket Fuel (Diluted/Nitro) ou Energia Nuclear (2500 MW/usina).',
    },
    powerPreset: { recipeId: 'Power_Build_GeneratorNuclear_C_Desc_NuclearFuelRod_C', targetMW: 10000 },
    elevatorGoals: [
      { itemId: 'Desc_SpaceElevatorPart_7_C', totalRequired: 500, suggestedRate: 4 },
      { itemId: 'Desc_SpaceElevatorPart_6_C', totalRequired: 500, suggestedRate: 4 },
      { itemId: 'Desc_SpaceElevatorPart_9_C', totalRequired: 100, suggestedRate: 1 },
      { itemId: 'Desc_SpaceElevatorPart_8_C', totalRequired: 250, suggestedRate: 2 },
    ],
    priorities: [
      {
        itemId: 'Desc_AluminumPlate_C',
        scale: 'high',
        recommendedRate: 180,
        note: { en: 'Needed for Belt Mk.5, Heat Sinks, and Drones — watch the Water recycling loop!', 'pt-BR': 'Usado em Esteira Mk.5, Dissipadores e Drones — atenção ao loop de água reciclada!' },
      },
      {
        itemId: 'Desc_AluminumCasing_C',
        scale: 'high',
        recommendedRate: 240,
        note: { en: 'Consumed heavily by Radio Control Units, Fused Frames, and Turbo Motors.', 'pt-BR': 'Consumido em massa por RCUs, Armações Fundidas e Motores Turbo.' },
      },
      {
        itemId: 'Desc_ModularFrameFused_C',
        scale: 'high',
        recommendedRate: 10,
        note: { en: 'Core ingredient for Pressure Conversion Cubes and Nuclear Pasta.', 'pt-BR': 'Ingrediente central para Cubos de Conversão de Pressão e Massa Nuclear.' },
      },
      {
        itemId: 'Desc_ComputerSuper_C',
        scale: 'medium',
        recommendedRate: 5,
        note: { en: 'Powers Assembly Director Systems, Nuclear, and Phase 5 tech.', 'pt-BR': 'Base para Sistemas Diretores de Montagem, Nuclear e Fase 5.' },
      },
    ],
    topAlternates: [
      {
        recipeId: 'Recipe_Alternate_SloppyAlumina_C',
        impact: 'S',
        reason: { en: 'Sloppy Alumina eliminates Silica byproduct completely — cleanest Aluminum setup.', 'pt-BR': 'Alumina Pastosa elimina totalmente o subproduto de Sílica — cadeia de Alumínio muito mais limpa.' },
      },
      {
        recipeId: 'Recipe_PureAluminumIngot_C',
        impact: 'S',
        reason: { en: 'Pure Aluminum Ingot smelts Scrap straight to Ingots in Smelters with zero Silica.', 'pt-BR': 'Lingote de Alumínio Puro funde sucata direto em Fundições sem precisar de Sílica.' },
      },
      {
        recipeId: 'Recipe_Alternate_DilutedFuel_C',
        impact: 'S',
        reason: { en: 'Diluted Fuel in Blenders converts Heavy Oil + Water directly into massive Fuel output.', 'pt-BR': 'Combustível Diluído no Blender converte Óleo Pesado + Água direto em combustível em escala gigante.' },
      },
    ],
  },
  {
    phase: 5,
    tiers: 'Tier 9',
    title: { en: 'Phase 5 — Save the Day', 'pt-BR': 'Fase 5 — Salve o Dia' },
    summary: {
      en: 'Quantum technology: Converters, Quantum Encoders, Belt Mk.6 (1200/min), SAM/Ficsite chains, Dark Matter loops, and final Space Elevator delivery.',
      'pt-BR': 'Tecnologia quântica: Conversores, Codificadores Quânticos, Esteira Mk.6 (1200/min), cadeias de SAM/Ficsita, loops de Matéria Escura e entrega final do Elevador Espacial.',
    },
    powerMilestone: {
      en: 'Plan for 40,000+ MW with Power Storage buffers (Particle Accelerators & Quantum Encoders spike hard!).',
      'pt-BR': 'Planeje 40.000+ MW com baterias de buffer (Aceleradores e Codificadores Quânticos têm picos enormes!).',
    },
    elevatorGoals: [
      { itemId: 'Desc_SpaceElevatorPart_9_C', totalRequired: 1000, suggestedRate: 5 },
      { itemId: 'Desc_SpaceElevatorPart_10_C', totalRequired: 1000, suggestedRate: 5 },
      { itemId: 'Desc_SpaceElevatorPart_11_C', totalRequired: 256, suggestedRate: 2 },
      { itemId: 'Desc_SpaceElevatorPart_12_C', totalRequired: 200, suggestedRate: 2 },
    ],
    priorities: [
      {
        itemId: 'Desc_SAMFluctuator_C',
        scale: 'high',
        recommendedRate: 20,
        note: { en: 'Key bottleneck for Converters, Portals, and Phase 5 elevator parts.', 'pt-BR': 'Gargalo principal para Conversores, Portais e peças finais da Fase 5.' },
      },
      {
        itemId: 'Desc_TimeCrystal_C',
        scale: 'high',
        recommendedRate: 30,
        note: { en: 'Made from Diamonds — feeds Superposition Oscillators and Ballistic Warp Drives.', 'pt-BR': 'Feito de Diamantes — alimenta Osciladores de Superposição e Propulsores de Dobra.' },
      },
      {
        itemId: 'Desc_FicsiteMesh_C',
        scale: 'high',
        recommendedRate: 60,
        note: { en: 'Required for Belt Mk.6 (1200/min) and late-game quantum components.', 'pt-BR': 'Usado para Esteira Mk.6 (1200/min) e componentes quânticos finais.' },
      },
    ],
    topAlternates: [
      {
        recipeId: 'Recipe_Alternate_RocketFuel_Nitro_C',
        impact: 'S',
        reason: { en: 'Nitro Rocket Fuel skips Turbofuel entirely for insane late-game power.', 'pt-BR': 'Nitro Rocket Fuel pula o Turbofuel inteiro para geração absurda de energia.' },
      },
      {
        recipeId: 'Recipe_Alternate_DarkMatter_Crystallization_C',
        impact: 'A',
        reason: { en: 'Simplifies Dark Matter Crystal production when balancing Excited Photonic Matter loops.', 'pt-BR': 'Simplifica Cristais de Matéria Escura ao balancear loops de Matéria Fotônica.' },
      },
    ],
  },
];
