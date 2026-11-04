export type NavigationSearchItem = {
  label: string;
  children?: NavigationSearchItem[];
};

export function filterNavigationItems<T extends NavigationSearchItem>(
  items: T[],
  sectionLabel: string,
  query: string,
  canView: (item: T) => boolean,
): T[] {
  const term = query.trim().toLocaleLowerCase();
  const sectionMatches = Boolean(term) && sectionLabel.toLocaleLowerCase().includes(term);

  return items.flatMap(item => {
    if (!canView(item)) return [];

    const visibleChildren = item.children?.filter(canView);
    const itemMatches = !term || sectionMatches || item.label.toLocaleLowerCase().includes(term);
    if (itemMatches) {
      return [item.children ? { ...item, children: visibleChildren } as T : item];
    }

    const matchingChildren = visibleChildren?.filter(child => child.label.toLocaleLowerCase().includes(term));
    return matchingChildren?.length
      ? [{ ...item, children: matchingChildren } as T]
      : [];
  });
}
