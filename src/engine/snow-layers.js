// Live visual controls shared by the winter terrain, sky and cached prop materials.
// Nothing here is saved in a mission, recorded to a replay or read by the simulation.
export const SNOW_LAYERS = Object.freeze({
  snowSky: 'Skylight', snowWrap: 'Subsurface scattering', snowCrust: 'Crystal grains', snowGlints: 'Glints',
  snowDrift: 'Wind ridges', snowCover: 'Accumulation', snowPrint: 'Deformation', snowRefill: 'Refill',
  snowPowder: 'Powder', snowFall: 'Snowfall', snowBlow: 'Spindrift', snowHalo: 'Ice halo',
});

export const snowControls = Object.fromEntries(Object.keys(SNOW_LAYERS).map(key => [key, { value: 1 }]));
