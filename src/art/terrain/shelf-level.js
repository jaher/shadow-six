/** The desert shelf's sand cap sits just below the walkway datum.
 * Props and their projected shadows need the surface, not the paths
 * or the terrain under the shelf. This is an absolute world height. */
export const shelfSurface = level => level - .02;
