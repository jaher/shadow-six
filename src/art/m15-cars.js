/**
 * M15 Paris Burning: the parked cars, lorries and motorcycles of 1944 Paris, the cars stopped on the bridges and the
 * moored skiffs (art/m15-paris.js draws them and registers each as a block-2 footprint on the nav grid and the body
 * solids: the squad and the garrison walk round them, the walkers too).
 *
 * Canal-edges lane (user 12-06: "there is a car crossing the edge", "Placement of some cars doesnt make sense in that
 * paris mission"): the street cars stood anywhere — over the quay edge and in its parapet, on lawns, squares and
 * pavements, angled across the avenues, in mid-carriageway, under trees, against benches, the Louvre and a Wallace
 * fountain. Each is now parked where a car of 1944 would be: on a kerbed carriageway, parallel to it, its flank 0.3 m
 * off the kerb, nose with the (right-hand) traffic, in the nearest free kerbside slot to where it stood: off every
 * crossing, bridgehead, plaza, lawn, block, monument, tree, bench, stall and kiosk, clear of the squad's and the
 * patrols' walks and a metre off each other. The German vehicles keep their posts (the Kommandantur yard, the
 * Parvis watch post); the bridge cars stand at the deck kerbs as before; two cars with no free kerb within reach
 * are gone. tests/unit/m15-quays.test.mjs holds every street car to these rules.
 * Rows: [model, x, z, heading (nose along (cos, sin)), paint, deck y (bridge cars)].
 * (The rows keep the old list's order: the order the vehicle models first load in, and the load tasks with it.)
 * @module art/m15-cars
 */
export const PARIS_VEHICLE_PLACEMENTS = [
  ['sdkfz251_c', 78.98, 33.81, -0.19, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['citroen11', 25.15, 25.91, -2.9, 'grey'],   // Avenue de la Grande-Armée
  ['horch901', 48.62, 59.95, -1.4, 'grey_top'],   // Avenue Kléber
  ['citroen11', 74.58, 29.59, 2.96, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['r75_sidecar', 51.32, 12.82, 1.73, 'grey'],   // Avenue de Wagram
  ['opel_blitz_cargo', 116.01, 48.0, -2.91, 'grey'],   // Champs-Élysées
  ['horch901', 125.58, 49.97, -2.92, 'grey_top'],   // Champs-Élysées
  ['citroen11', 161.53, 65.79, 0.19, 'grey'],   // Champs-Élysées
  ['kubelwagen', 195.02, 63.84, -2.95, 'grey_top'],   // Champs-Élysées
  ['r75_sidecar', 78.25, 47.0, 0.24, 'grey'],   // Champs-Élysées
  ['horch901', 210.69, 37.13, 0.15, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['opel_blitz_cargo', 235.81, 74.15, 0.01, 'grey'],   // Rue de Rivoli
  ['horch901', 278.31, 76.6, 0.08, 'grey_top'],   // Rue de Rivoli
  ['citroen11', 294.32, 71.61, -3.03, 'grey'],   // Rue de Rivoli
  ['opel_blitz_cargo', 315.41, 81.0, 0.19, 'grey'],   // Rue de Rivoli
  ['kubelwagen', 328.43, 84.42, 0.28, 'grey_top'],   // Rue de Rivoli
  ['opel_blitz_tanker', 344.41, 82.98, -2.78, 'grey'],   // Rue de Rivoli
  ['r75_sidecar', 360.93, 89.25, -2.75, 'grey'],   // Rue de Rivoli
  ['citroen11', 377.19, 96.02, -2.77, 'grey'],   // Rue de Rivoli
  ['citroen11', 397.79, 103.22, -2.83, 'grey'],   // Rue de Rivoli
  ['opel_blitz_cargo', 298.3, 55.17, 0.24, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['kubelwagen', 311.07, 58.73, 0.24, 'grey_top'],   // Avenue de Friedland / Boulevard Haussmann
  ['horch901', 334.7, 59.07, -2.91, 'grey_top'],   // Avenue de Friedland / Boulevard Haussmann
  ['citroen11', 347.56, 67.39, 0.24, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['opel_blitz_cargo', 362.55, 66.07, -2.9, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['horch901', 306.37, 73.15, -3, 'grey'],   // Rue de Rivoli
  ['r75_sidecar', 274.1, 69.64, -3.06, 'grey'],   // Rue de Rivoli
  ['opel_blitz_cargo', 251.13, 44.2, 0.21, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['kubelwagen', 379.59, 170.63, -2.91, 'grey_top'],   // Boulevard Saint-Germain (E)
  ['opel_blitz_cargo', 388.2, 142.8, 0.3, 'grey'],   // German vehicles at their posts
  ['opel_blitz_cargo', 181.55, 156.46, 1.46, 'grey'],   // the Esplanade des Invalides avenue
  ['opel_blitz_cargo', 206.51, 147.19, -1.6, 'grey'],   // Rue de Constantine
  ['kubelwagen', 182.24, 166.19, 1.46, 'grey'],   // the Esplanade des Invalides avenue
  ['horch901', 95.57, 166.03, -2.58, 'grey_top'],   // Avenue de la Bourdonnais
  ['citroen11', 84.95, 204.6, 0.55, 'grey'],   // Avenue de Suffren
  ['r75_sidecar', 131.03, 188.07, -2.58, 'grey'],   // Avenue de la Bourdonnais
  ['citroen11', 140.72, 142.23, 0.06, 'grey'],   // Rue Saint-Dominique
  ['citroen11', 244.25, 133.62, -2.82, 'grey'],   // Boulevard Saint-Germain (W)
  ['kubelwagen', 222.51, 126.16, -2.82, 'grey'],   // Boulevard Saint-Germain (W)
  ['citroen11', 332.27, 164.22, 0.24, 'grey'],   // Boulevard Saint-Germain (E)
  ['citroen11', 286.67, 185.56, 1.47, 'grey'],   // Rue du Bac (Pont Royal S approach)
  ['r75_sidecar', 377.23, 175.36, 0.23, 'grey'],   // Boulevard Saint-Germain (E)
  ['citroen11', 43.72, 87.98, -1.4, 'grey'],   // Avenue Kléber
  ['opel_blitz_cargo', 385.69, 76.61, 0.25, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['citroen11', 403.31, 81.35, 0.25, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['horch901', 417.8, 109.6, -2.84, 'grey_top'],   // Rue de Rivoli
  ['r75_sidecar', 365.78, 71.97, 0.24, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['citroen11', 73.89, 197.77, 0.55, 'grey'],   // Avenue de Suffren
  ['horch901', 79.03, 200.95, 0.55, 'grey_top'],   // Avenue de Suffren
  ['r75_sidecar', 23.38, 189.97, -0.91, 'grey'],   // the Right Bank quays (river-side kerb)
  ['citroen11', 5.03, 212.83, -0.9, 'grey'],   // the Right Bank quays (river-side kerb)
  ['citroen11', 275.29, 148.3, 0.28, 'grey'],   // Boulevard Saint-Germain (W)
  ['r75_sidecar', 264.99, 140.08, -2.85, 'grey'],   // Boulevard Saint-Germain (W)
  ['citroen11', 56.94, 142.87, -1.01, 'grey'],   // the Right Bank quays (river-side kerb)
  ['horch901', 212.55, 122.97, -2.82, 'grey_top'],   // Boulevard Saint-Germain (W)
  ['citroen11', 94.97, 51.0, 0.24, 'grey'],   // Champs-Élysées
  ['horch901', 118.11, 28.51, -0.02, 'grey_top'],   // Avenue de Friedland / Boulevard Haussmann
  ['opel_blitz_cargo', 143.16, 68.96, -0.79, 'grey'],   // Avenue Montaigne
  ['citroen11', 146.71, 142.61, 0.06, 'grey'],   // Rue Saint-Dominique
  ['citroen11', 318.18, 160.69, 0.25, 'grey'],   // Boulevard Saint-Germain (E)
  ['citroen11', 91.56, 41.82, -2.9, 'grey'],   // Champs-Élysées
  ['horch901', 100.02, 29.97, -0.15, 'grey_top'],   // Avenue de Friedland / Boulevard Haussmann
  ['citroen11', 137.85, 69.67, 2.36, 'grey'],   // Avenue Montaigne
  ['r75_sidecar', 154.1, 55.95, -2.94, 'grey'],   // Champs-Élysées
  ['citroen11', 88.29, 32.09, -0.2, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['opel_blitz_cargo', 108.47, 28.73, -0.08, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['citroen11', 133.61, 73.91, 2.36, 'grey'],   // Avenue Montaigne
  ['horch901', 138.6, 73.88, -0.79, 'grey_top'],   // Avenue Montaigne
  ['citroen11', 186.71, 88.26, -0.13, 'grey'],   // the Right Bank quays (river-side kerb)
  ['r75_sidecar', 175.07, 68.51, 0.19, 'grey'],   // Champs-Élysées
  ['citroen11', 356.05, 64.22, -2.9, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['horch901', 374.56, 68.81, -2.9, 'grey_top'],   // Avenue de Friedland / Boulevard Haussmann
  ['citroen11', 394.59, 79.13, 0.25, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['opel_blitz_cargo', 415.25, 84.12, 0.25, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['r75_sidecar', 364.62, 90.79, -2.75, 'grey'],   // Rue de Rivoli
  ['citroen11', 383.21, 98.27, -2.79, 'grey'],   // Rue de Rivoli
  ['horch901', 369.72, 100.05, 0.39, 'grey_top'],   // Rue de Rivoli
  ['citroen11', 388.82, 100.22, -2.81, 'grey'],   // Rue de Rivoli
  ['r75_sidecar', 424.28, 111.52, -2.84, 'grey'],   // Rue de Rivoli
  ['citroen11', 61.68, 135.23, -1.01, 'grey'],   // the Right Bank quays (river-side kerb)
  ['horch901', 41.38, 165.57, -0.96, 'grey_top'],   // the Right Bank quays (river-side kerb)
  ['citroen11', 382.44, 104.9, 0.34, 'grey'],   // Rue de Rivoli
  ['horch901', 165.11, 167.43, -1.64, 'grey_top'],   // Rue Fabert
  ['citroen11', 192.65, 87.48, -0.13, 'grey'],   // the Right Bank quays (river-side kerb)
  ['horch901', 201.81, 35.81, 0.14, 'grey_top'],   // Avenue de Friedland / Boulevard Haussmann
  ['citroen11', 246.16, 68.05, -3.12, 'grey'],   // Rue de Rivoli
  ['r75_sidecar', 233.95, 67.78, -3.12, 'grey'],   // Rue de Rivoli
  ['citroen11', 227.67, 128.06, -2.82, 'grey'],   // Boulevard Saint-Germain (W)
  ['citroen11', 311.04, 130.44, -2.96, 'grey'],   // the Left Bank quays (river-side kerb)
  ['horch901', 340.64, 88.26, 0.35, 'grey_top'],   // Rue de Rivoli
  ['citroen11', 310.42, 158.65, 0.26, 'grey'],   // Boulevard Saint-Germain (E)
  ['r75_sidecar', 324.76, 162.46, 0.24, 'grey'],   // Boulevard Saint-Germain (E)
  ['citroen11', 31.4, 132.08, 1.72, 'grey'],   // Avenue Kléber
  ['citroen11', 97.29, 212.21, 0.55, 'grey'],   // Avenue de Suffren
  ['horch901', 102.43, 215.39, 0.55, 'grey_top'],   // Avenue de Suffren
  ['citroen11', 147.68, 198.6, -2.58, 'grey'],   // Avenue de la Bourdonnais
  ['horch901', 142.63, 195.45, -2.58, 'grey_top'],   // Avenue de la Bourdonnais
  ['citroen11', 162.21, 170.58, 1.5, 'grey'],   // Rue Fabert
  ['citroen11', 123.7, 224.64, -2.59, 'grey'],   // Avenue de Suffren
  ['citroen11', 152.7, 142.98, 0.06, 'grey'],   // Rue Saint-Dominique
  ['citroen11', 350.22, 62.79, -2.9, 'grey'],   // Avenue de Friedland / Boulevard Haussmann
  ['horch901', 344.43, 61.39, -2.91, 'grey_top'],   // Avenue de Friedland / Boulevard Haussmann
  ['citroen11', 362.37, 171.62, 0.24, 'grey'],   // Boulevard Saint-Germain (E)
  ['horch901', 417.33, 186.23, 0.31, 'grey_top'],   // Boulevard Saint-Germain (E)
  ['horch901', 36.71, 132.41, -1.43, 'grey_top'],   // Avenue Kléber
  ['citroen11', 94.76, 96.68, 0.87, 'grey'],   // Avenue Marceau
  ['horch901', 129.76, 82.72, -0.79, 'grey_top'],   // Avenue Montaigne
  ['citroen11', 164.69, 90.15, -0.06, 'grey'],   // the Right Bank quays (river-side kerb)
  ['citroen11', 238.57, 131.72, -2.82, 'grey'],   // Boulevard Saint-Germain (W)
  // ALL 8 SEINE BRIDGES: one car or lorry at each deck kerb (exact flat arch crown height, full OBB collision)
  ['citroen11', 54.5, 162.98, 0.593, 'grey', 3.90],
  ['horch901', 61.25, 162.46, 3.735, 'grey_top', 3.90],
  ['citroen11', 113.2, 109.75, 1.309, 'grey', 4.18],
  ['horch901', 118.7, 114.07, 4.451, 'grey_top', 4.18],
  ['horch901', 175.1, 98.25, 1.501, 'grey_top', 4.00],
  ['citroen11', 179.68, 103.45, 4.643, 'grey', 4.00],
  ['citroen11', 211.91, 95.26, 1.641, 'grey', 4.02],
  ['horch901', 215.71, 101.04, 4.782, 'grey_top', 4.02],
  ['horch901', 280.46, 117.21, 4.939, 'grey_top', 3.90],
  ['citroen11', 352.17, 122.42, 1.78, 'grey', 4.58],
  ['opel_blitz_cargo', 355.35, 128.62, 4.922, 'grey', 4.58],
  ['r75_sidecar', 350.16, 131.91, 1.78, 'grey', 4.58],
  ['r75_sidecar', 391.72, 117.1, 1.833, 'grey', 2.86],
  // moored wooden river skiffs ("rowboat") floating in open Seine water, clear of the quay walls and the barges
  ['rowboat', 95.5, 115.2, -0.48, 'wood'],
  ['rowboat', 146.3, 99.2, -0.09, 'wood'],
  ['rowboat', 195.8, 104.2, -0.07, 'wood'],
  ['rowboat', 261.2, 105.2, 0.26, 'wood'],
  ['rowboat', 323.6, 118.0, 0.12, 'wood'],
  ['rowboat', 376.0, 116.8, -0.24, 'wood'],
  ['rowboat', 48.0, 184.5, -1.04, 'wood'],
  ['rowboat', 127.6, 114.2, -0.27, 'wood'],
  ['rowboat', 294.2, 121.0, 0.17, 'wood'],
  ['rowboat', 423.6, 167.2, 0.32, 'wood'],
  ['rowboat', 382.0, 152.5, 0.4, 'wood'],
  ['rowboat', 417.6, 165.4, 0.32, 'wood'],
  ['rowboat', 14.2, 215.2, -0.86, 'wood'],
  ['rowboat', 101.4, 112.2, -0.48, 'wood'],
];
