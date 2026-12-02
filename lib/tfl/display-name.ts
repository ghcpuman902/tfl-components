/**
 * Display only: TfL data sometimes carries a space before punctuation
 * ("Tower Gardens , Tower"). Ids and search matching keep the raw name.
 */
export const tidyDisplayName = (name: string) =>
  name.replace(/\s+(?=[,.;:!?])/g, "")

/** The same items with tidied names, for display; ids and other fields are untouched. */
export const withTidyNames = <T extends { name: string }>(items: readonly T[]): T[] =>
  items.map((item) => {
    const name = tidyDisplayName(item.name)
    return name === item.name ? item : { ...item, name }
  })
