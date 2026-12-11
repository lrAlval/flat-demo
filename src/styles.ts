import type { Design } from './designs.ts';

// Style presets (#110): colours and materials for any layout. The colours are copied into the layout, so a later change
// here does not repaint a saved one; the materials follow the layout's `style`.
export type Materials = { /** Legs, handles and lamps. */ metal: string; /** Bed linen and cushions. */ linen: string; /** How matt the wood is, 0-1. */ roughness: number };
export type Style = Pick<Design, 'palette' | 'moods'> & { id: string; name: string; materials: Materials };

const mood = (sky: string, fill: string, ambient: number) => ({ palette: { sky, fill }, ambient });
export const styles: Style[] = [
  { id: 'scandinavian', name: 'Scandinavian', materials: { metal: '#9a9d9b', linen: '#f2eee5', roughness: .65 },
    palette: { dominant: '#eeeae2', secondary: '#c9b79c', accent: '#3f6e73', floor: '#d8c3a2', walls: '#f4f1ea' },
    moods: { reading: mood('#2b2019', '#ffcf9a', .4), work: mood('#e6ebee', '#f6f8ff', 1), evening: mood('#30241e', '#ffc38a', .5), movie: mood('#111418', '#7d8fb0', .15) } },
  { id: 'japandi', name: 'Japandi', materials: { metal: '#2f302e', linen: '#ddd3c2', roughness: .9 },
    palette: { dominant: '#ece6dc', secondary: '#8a7a66', accent: '#2f3a33', floor: '#b89b7a', walls: '#ece6dc' },
    moods: { reading: mood('#2a2019', '#ffc98f', .35), work: mood('#e8e4dc', '#f8f4ec', 1), evening: mood('#2c2420', '#ffbe82', .45), movie: mood('#121212', '#6f7f99', .12) } },
  { id: 'mid-century', name: 'Mid-century', materials: { metal: '#b08d4c', linen: '#efe3c8', roughness: .4 },
    palette: { dominant: '#f1ece3', secondary: '#7a4e30', accent: '#2f6f6a', floor: '#bd8f60', walls: '#f1ece3' },
    moods: { reading: mood('#2b1d12', '#ffc27f', .35), work: mood('#ece7dc', '#fff6e6', 1), evening: mood('#2e2016', '#ffb874', .45), movie: mood('#141310', '#8a7f6a', .12) } },
  // After a designer's show flat of this plan: warm grey walls, light oak, white with black and brass; upholstery in the ochre of the cushions.
  { id: 'warm-modern', name: 'Warm modern', materials: { metal: '#b8955a', linen: '#f1ede6', roughness: .55 },
    palette: { dominant: '#f4f2ee', secondary: '#c9a273', accent: '#b28450', floor: '#cfae82', walls: '#b3ada5' },
    moods: { reading: mood('#2a221b', '#ffc988', .35), work: mood('#e9e6e1', '#fbf6ee', 1), evening: mood('#2b231d', '#ffb86e', .5), movie: mood('#121212', '#7f8aa0', .12) } },
];

/** A layout's materials; one in no preset style, such as a mix, gets the first style's. */
export const materialsOf = ({ style }: Pick<Design, 'style'>): Materials => (styles.find(s => s.id === style) ?? styles[0]).materials;

/** A wall becomes a feature wall, or plain again. */
export const toggleFeatureWall = (layout: Design, wall: string): Design => {
  const walls = layout.featureWalls ?? [], featureWalls = walls.includes(wall) ? walls.filter(w => w !== wall) : [...walls, wall];
  const { featureWalls: _, ...rest } = layout;
  return featureWalls.length ? { ...rest, featureWalls } : rest;
};

/** The same furniture in another style. */
export const restyle = (layout: Design, { id, palette, moods }: Style): Design => ({ ...layout, style: id, palette: { ...palette }, moods: structuredClone(moods) });
