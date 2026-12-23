// Crew roles for Full Load (design trial). Each role is one small edge and nothing else; with no role set every number below is 1 and
// the game plays exactly as before. The numbers are mutable on purpose so tools/rolesim.mjs can sweep them.
export const ROLES = ['wrapper', 'hauler', 'loader'];
export const ROLE_TUNE = {
  wrapSpeed: 1.2,       // Wrapper: pad-wrap and take-apart 20% faster
  haulDrain: 0.8,       // Hauler: heavy and team-carried loads drain 20% less energy
  loaderPenalty: 0.5,   // Loader: placement penalties on the pieces they set are halved (1 = full penalty)
  autoWrap: false,      // Wrapper: furniture they pick up is padded automatically, no hold needed
  wrapShare: 0,         // Wrapper pay: share of the points a pad-wrap saved (a scuff would have halved the piece), split between the wrappers
};
