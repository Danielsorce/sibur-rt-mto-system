export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function showToast(message, type = 'info') {
    let container = document.querySelector('.toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => toast.remove(), 3500);
}

export function renderWarehouseTable(tbody, stocks) {
    tbody.innerHTML = '';

    if (stocks.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#64748B;">Нет данных о складских остатках</td></tr>';
        return;
    }

    stocks.forEach((row) => {
        const probPercent = (Number(row.max_deficit_prob) * 100).toFixed(1);
        const isHighRisk = Number(row.max_deficit_prob) > 0.05;
        const tr = document.createElement('tr');

        tr.innerHTML = `
      <td><strong>МТР-${escapeHtml(row.material_id)}</strong></td>
      <td>${escapeHtml(row.material_name)}</td>
      <td>${escapeHtml(row.enterprise_unit)}</td>
      <td>${Number(row.current_stock).toLocaleString('ru-RU')} / ${Number(row.max_capacity).toLocaleString('ru-RU')} ${escapeHtml(row.unit)}</td>
      <td>${probPercent}%</td>
      <td>
        <span class="badge ${isHighRisk ? 'badge-danger' : 'badge-ok'}">
          ${isHighRisk ? 'Риск дефицита' : 'В норме'}
        </span>
      </td>
    `;
        tbody.appendChild(tr);
    });
}

export function renderOrdersTable(tbody, orders, isAdmin = false) {
    tbody.innerHTML = '';
    const colSpan = isAdmin ? 7 : 6;

    if (orders.length === 0) {
        tbody.innerHTML = `<tr><td colspan="${colSpan}" style="text-align:center;color:#64748B;">Заказы не найдены</td></tr>`;
        return;
    }

    orders.forEach((ord) => {
        const tr = document.createElement('tr');
        const costFormatted = Number(ord.total_cost) > 0
            ? `${Number(ord.total_cost).toLocaleString('ru-RU')} ₽`
            : '—';

        const adminActionCell = isAdmin
            ? `<td><button type="button" class="btn btn-outline btn-delete-order" data-id="${escapeHtml(ord.order_id)}" style="padding:0.3rem 0.65rem;font-size:0.8rem;border-color:#EF4444;color:#EF4444;">Удалить</button></td>`
            : '';

        tr.innerHTML = `
      <td><strong>ЗК-${escapeHtml(ord.order_id)}</strong></td>
      <td>${escapeHtml(ord.material_name)}</td>
      <td>${escapeHtml(ord.supplier_name)}</td>
      <td>${Number(ord.order_quantity).toLocaleString('ru-RU')} ${escapeHtml(ord.unit)}</td>
      <td>${costFormatted}</td>
      <td>${escapeHtml(ord.order_date.slice(0, 10))} → ${escapeHtml(ord.expected_delivery_date.slice(0, 10))}</td>
      ${adminActionCell}
    `;
        tbody.appendChild(tr);
    });
}

export function renderSuppliersGrid(container, suppliers, favoriteIds) {
    container.innerHTML = '';

    if (suppliers.length === 0) {
        container.innerHTML = '<p style="color:#64748B;">Поставщики не найдены.</p>';
        return;
    }

    suppliers.forEach((sup) => {
        const isFav = favoriteIds.includes(Number(sup.supplier_id));
        const reliabilityPct = Math.round(Number(sup.reliability_index) * 100);
        const materialsHtml = sup.materials.length > 0
            ? sup.materials.map((m) => `<li>${escapeHtml(m.material_name)}: <strong>${Number(m.base_price).toLocaleString('ru-RU')} ₽/${escapeHtml(m.unit)}</strong> (MOQ: ${escapeHtml(m.moq)})</li>`).join('')
            : '<li>Нет привязанных позиций МТР</li>';

        const params = new URLSearchParams({ supplier_id: sup.supplier_id });
        if (sup.materials.length > 0) {
            params.set('material_id', sup.materials[0].material_id);
        }

        const article = document.createElement('article');
        article.className = 'card supplier-card';
        article.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:start;gap:0.5rem;">
        <h3>${escapeHtml(sup.supplier_name)}</h3>
        <button type="button" class="btn-fav ${isFav ? 'active' : ''}" data-id="${escapeHtml(sup.supplier_id)}">
          ${isFav ? '★ В избранном' : '☆ В избранное'}
        </button>
      </div>
      <p class="supplier-meta">
        Надежность: <span class="badge ${reliabilityPct >= 90 ? 'badge-ok' : 'badge-warn'}">${reliabilityPct}%</span>
        • ${escapeHtml(sup.payment_terms || 'Условия не указаны')}
      </p>
      <ul style="font-size:0.85rem;padding-left:1.2rem;margin-bottom:1rem;color:#334155;">
        ${materialsHtml}
      </ul>
      <a href="create-request.html?${params.toString()}" class="btn btn-outline" style="width:100%;text-align:center;">Сформировать заказ</a>
    `;
        container.appendChild(article);
    });
}