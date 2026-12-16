// Element IDs shared by the search box and its results list, which the box
// points at with aria-controls and aria-activedescendant.

/** The results list. */
export const RESULTS_ID = 'search-results'

/** One result, by its index in the list. */
export const resultId = (index: number) => `search-result-${index}`
