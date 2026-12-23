// What to call the things we take home.

/** The name the survey gave the place; until there is one, the picture's hash. */
export const placeTitle = ({ title, world }) => title || `Landscape ${world.seed.toString(16).padStart(8, '0')}`

export function fileName(context, suffix) {
  const slug = placeTitle(context).toLowerCase().replace(/[^a-z0-9]+/g, '-')
  return `anabasis-${slug}${suffix}`
}
