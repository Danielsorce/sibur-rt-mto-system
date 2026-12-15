const FAV_KEY = 'sibur_fav_suppliers';

export function getFavoriteSuppliers() {
    try {
        const raw = localStorage.getItem(FAV_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

export function toggleFavoriteSupplier(supplierId) {
    const favs = getFavoriteSuppliers();
    const id = Number(supplierId);
    const exists = favs.includes(id);
    const updated = exists ? favs.filter((item) => item !== id) : [...favs, id];

    localStorage.setItem(FAV_KEY, JSON.stringify(updated));
    return !exists;
}