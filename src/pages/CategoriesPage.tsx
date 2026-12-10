import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Header, type MenuView } from "@/components/layout/Header";
import { CategoryTile } from "@/components/category/CategoryTile";
import { Loader, ErrorState } from "@/components/ui/StatusStates";
import { CategoryIcon } from "@/components/ui/Icon";
import { SessionGate } from "@/components/layout/SessionGate";
import { useSession } from "@/context/SessionContext";
import { useCategories } from "@/hooks/useCategories";
import { getImageUrl } from "@/utils/imageUrl";
import staticImage from "@/assets/images/staticimage.jpg";

interface CategoryRow {
  id: string;
  name: string;
  parentName: string;
  image?: string | null;
  href: string;
  state: Record<string, unknown>;
}

/**
 * The brand has exactly two top-level categories today (Food and
 * Shisha), but this page renders whatever the API returns rather than
 * hardcoding that — the "Shisha" one just gets a visually distinct
 * treatment if its name/icon matches "shisha".
 */
function CategoriesContent({ searchQuery, menuView }: { searchQuery: string; menuView: MenuView }) {
  const { session } = useSession();
  const { categories, isLoading, error } = useCategories(session.branchId, session.companyId);

  if (isLoading) return <Loader label="Loading categories…" />;
  if (error) return <ErrorState message={error} />;

  const normalizedSearch = searchQuery.trim().toLocaleLowerCase();
  const matches = (name?: string) =>
    !normalizedSearch || (name || "").toLocaleLowerCase().includes(normalizedSearch);

  const shishaCategory = categories.find((c) => c.icon === "shisha" || c.id === "shisha" || /shisha/i.test(c.name));
  const regularCategories = categories.filter((c) => c !== shishaCategory);

  const sections: ReactNode[] = [];
  const rows: CategoryRow[] = [];
  const seenRowIds = new Set<string>();

  const addRow = (row: CategoryRow) => {
    if (seenRowIds.has(row.id)) return;
    seenRowIds.add(row.id);
    rows.push(row);
  };

  regularCategories.forEach((cat) => {
    // Each category only shows its own subcategories. A panel is decided
    // by the full (unfiltered) data so that a search only hides tiles, it
    // never changes how a category is laid out.
    const isPanel = cat.subCategories.length > 0;
    const visibleSubs = cat.subCategories.filter((sub) => matches(sub.name));

    if (!isPanel) {
      if (!matches(cat.name)) return;
      sections.push(
        <div id="category-grid" key={cat.id} className="category-grid" role="list">
          <CategoryTile
            key={cat.id}
            id={cat.id}
            name={cat.name}
            icon={cat.icon}
            image={getImageUrl(cat.image)}
            href="/category"
            state={{ categoryId: cat.id, categoryName: cat.name }}
          />
        </div>
      );
      addRow({
        id: cat.id,
        name: cat.name,
        parentName: "—",
        image: cat.image,
        href: "/category",
        state: { categoryId: cat.id, categoryName: cat.name },
      });
      return;
    }

    if (visibleSubs.length === 0) return;

    sections.push(
      <section
        key={cat.id}
        className="shisha-panel"
        aria-labelledby={`cat-heading-${cat.id}`}
      >
        <h2 id={`cat-heading-${cat.id}`} className="shisha-panel__heading">
          <span className="shisha-panel__icon">
            <CategoryIcon name={cat.icon} />
          </span>
          {cat.name}
          <span className="shisha-panel__icon">
            <CategoryIcon name={cat.icon} />
          </span>
        </h2>
        <p className="shisha-panel__tagline">Elevate your experience.</p>
        <div
          id={`cat-grid-${cat.id}`}
          className="category-grid category-grid--panel"
          role="list"
        >
          {visibleSubs.map((sub) => (
            <CategoryTile
              key={sub.id}
              id={sub.id}
              name={sub.name}
              icon={sub.icon}
              image={getImageUrl(sub.image)}
              href="/menu"
              state={{ subcategoryId: sub.id, categoryId: cat.id }}
            />
          ))}
        </div>
      </section>
    );

    visibleSubs.forEach((sub) =>
      addRow({
        id: sub.id,
        name: sub.name,
        parentName: cat.name,
        image: sub.image,
        href: "/menu",
        state: { subcategoryId: sub.id, categoryId: cat.id },
      })
    );
  });

  if (shishaCategory && shishaCategory.subCategories.length > 0) {
    const visibleShishaSubs = shishaCategory.subCategories.filter((sub) => matches(sub.name));
    if (visibleShishaSubs.length > 0) {
      sections.push(
        <section key="shisha" className="shisha-panel" aria-labelledby="shisha-heading">
          <h2 id="shisha-heading" className="shisha-panel__heading">
            <span className="shisha-panel__icon">
              <CategoryIcon name="shisha" />
            </span>
            Shisha
            <span className="shisha-panel__icon">
              <CategoryIcon name="shisha" />
            </span>
          </h2>
          <p className="shisha-panel__tagline">Elevate your experience.</p>
          <div id="shisha-grid" className="category-grid category-grid--shisha" role="list">
            {visibleShishaSubs.map((sub) => (
              <CategoryTile
                key={sub.id}
                id={sub.id}
                name={sub.name}
                icon={sub.icon}
                image={getImageUrl(sub.image)}
                href="/menu"
                state={{ subcategoryId: sub.id, categoryId: shishaCategory.id }}
                variant="shisha"
              />
            ))}
          </div>
        </section>
      );
      visibleShishaSubs.forEach((sub) =>
        addRow({
          id: sub.id,
          name: sub.name,
          parentName: "Shisha",
          image: sub.image,
          href: "/menu",
          state: { subcategoryId: sub.id, categoryId: shishaCategory.id },
        })
      );
    }
  }

  const hasResults = menuView === "grid" ? sections.length > 0 : rows.length > 0;
  const emptyMessage = normalizedSearch ? "No categories match your search." : "No categories available.";

  return (
    <div className="section">
      <p className="section-eyebrow">Explore our menu.</p>
      <header className="section__header">
        <h1 className="section__title">
          Something for <em>every</em> mood.
        </h1>
      </header>

      {menuView === "grid" ? (
        hasResults ? sections : <p className="category-grid__empty">{emptyMessage}</p>
      ) : hasResults ? (
        <div className="menu-table-wrap">
          <table className="menu-table">
            <thead>
              <tr>
                <th scope="col">Image</th>
                <th scope="col">Name</th>
                <th scope="col">Category</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div className="menu-table__image">
                      <img
                        src={getImageUrl(row.image) || staticImage}
                        alt=""
                        width={400}
                        height={300}
                        loading="lazy"
                        decoding="async"
                        onError={(event) => {
                          event.currentTarget.onerror = null;
                          event.currentTarget.src = staticImage;
                        }}
                      />
                    </div>
                  </td>
                  <th scope="row">{row.name}</th>
                  <td>{row.parentName}</td>
                  <td className="menu-table__action">
                    <Link to={row.href} state={row.state} className="btn btn-outline btn-sm">
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="category-grid__empty">{emptyMessage}</p>
      )}
    </div>
  );
}

export function CategoriesPage({
  menuView,
  onMenuViewChange,
}: {
  menuView: MenuView;
  onMenuViewChange: (view: MenuView) => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");

  return (
    <main className="page">
      <Header
        menuView={menuView}
        onMenuViewChange={onMenuViewChange}
        showCategorySelect={false}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
      />
      <SessionGate>
        <CategoriesContent searchQuery={searchQuery} menuView={menuView} />
      </SessionGate>
    </main>
  );
}
