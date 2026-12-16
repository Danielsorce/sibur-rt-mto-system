import {
    fetchCurrentUser, loginUser, registerUser, logoutUser, setCsrfToken,
    fetchDashboardData, fetchOrders, deleteOrder, fetchSuppliers, fetchCatalogs
} from './api.js';
import { renderWarehouseTable, renderOrdersTable, renderSuppliersGrid, showToast, escapeHtml } from './ui.js';
import { getFavoriteSuppliers, toggleFavoriteSupplier } from './storage.js';
import { initCreateOrderForm } from './validation.js';

// Определяем базовый путь в зависимости от того, открыт ли корневой index.html или страница в /pages/
const isInPagesDir = window.location.pathname.includes('/pages/');
const LOGIN_PATH = isInPagesDir ? 'login.html' : 'pages/login.html';
const HOME_PATH = isInPagesDir ? '../index.html' : 'index.html';

async function initAuthHeader() {
    const navList = document.querySelector('.main-nav ul');
    const isLoginPage = window.location.pathname.endsWith('login.html');

    try {
        const authState = await fetchCurrentUser();

        if (!authState.authenticated) {
            // Если пользователь не вошел и находится не на странице входа — перенаправляем на login.html
            if (!isLoginPage) {
                window.location.href = LOGIN_PATH;
            }
            return null;
        }

        // Если пользователь уже вошел и открыл login.html — отправляем на главную
        if (isLoginPage) {
            window.location.href = HOME_PATH;
            return authState.user;
        }

        setCsrfToken(authState.csrf_token);

        if (navList) {
            const existingLoginLink = navList.querySelector('a[href$="login.html"]')?.parentElement;
            if (existingLoginLink) existingLoginLink.remove();

            const li = document.createElement('li');
            li.style.cssText = 'display: flex; align-items: center; gap: 0.65rem; white-space: nowrap;';
            const roleLabel = authState.user.role === 'admin' ? 'Админ' : 'Специалист';
            li.innerHTML = `
                <span style="color:#E2E8F0;font-size:0.85rem;margin-right:0.5rem;">
                    ${escapeHtml(authState.user.login)} (${roleLabel})
                </span>
                <a href="#" id="logout-btn" style="background:rgba(0,0,0,0.25);">Выйти</a>
            `;
            navList.appendChild(li);

            document.getElementById('logout-btn').addEventListener('click', async (e) => {
                e.preventDefault();
                try {
                    await logoutUser();
                    setCsrfToken('');
                    showToast('Вы вышли из системы', 'info');
                    setTimeout(() => { window.location.href = LOGIN_PATH; }, 600);
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        }

        return authState.user;
    } catch {
        if (!isLoginPage) {
            window.location.href = LOGIN_PATH;
        }
        return null;
    }
}

function initLoginPage() {
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');

    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = document.getElementById('login-submit-btn');
            if (btn) {
                btn.disabled = true;
                btn.textContent = 'Выполняется вход...';
            }

            try {
                const res = await loginUser({
                    login: loginForm.elements['login'].value,
                    password: loginForm.elements['password'].value
                });
                setCsrfToken(res.csrf_token);
                showToast(`Добро пожаловать, ${res.user.full_name}!`, 'success');
                setTimeout(() => { window.location.href = HOME_PATH; }, 800);
            } catch (err) {
                showToast(err.message, 'error');
            } finally {
                if (btn) {
                    btn.disabled = false;
                    btn.textContent = 'Войти в систему';
                }
            }
        });
    }

    if (registerForm) {
        registerForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = registerForm.querySelector('button[type="submit"]');
            if (btn) btn.disabled = true;

            try {
                await registerUser({
                    full_name: registerForm.elements['full_name'].value,
                    login: registerForm.elements['login'].value,
                    password: registerForm.elements['password'].value,
                    role: registerForm.elements['role'].value
                });
                showToast('Аккаунт зарегистрирован! Теперь выполните вход.', 'success');
                registerForm.reset();
            } catch (err) {
                showToast(err.message, 'error');
            } finally {
                if (btn) btn.disabled = false;
            }
        });
    }
}

async function initDashboard() {
    const tbody = document.getElementById('warehouse-tbody');
    if (!tbody) return;

    try {
        const data = await fetchDashboardData();
        document.getElementById('kpi-fill').textContent = `${data.kpi.warehouse_fill_pct || 0}%`;
        document.getElementById('kpi-orders').textContent = data.kpi.total_orders || 0;
        document.getElementById('kpi-tco').textContent = `${Number(data.kpi.min_tco || 0).toLocaleString('ru-RU')} ₽`;
        document.getElementById('kpi-risks').textContent = data.kpi.risk_materials || 0;

        renderWarehouseTable(tbody, data.stocks);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function initOrdersPage(currentUser) {
    const tbody = document.getElementById('orders-tbody');
    const searchInput = document.getElementById('search-req');
    const supplierFilter = document.getElementById('supplier-filter');
    if (!tbody) return;

    const isAdmin = currentUser?.role === 'admin';

    // Добавляем колонку «Действие» в заголовок таблицы для администратора
    const headerRow = tbody.closest('table')?.querySelector('thead tr');
    if (isAdmin && headerRow && !headerRow.querySelector('.admin-col')) {
        const th = document.createElement('th');
        th.className = 'admin-col';
        th.textContent = 'Действие';
        headerRow.appendChild(th);
    }

    try {
        let orders = await fetchOrders();

        const uniqueSuppliers = [...new Set(orders.map((o) => o.supplier_name))];
        uniqueSuppliers.forEach((name) => {
            const opt = document.createElement('option');
            opt.value = name;
            opt.textContent = name;
            supplierFilter.appendChild(opt);
        });

        const applyFilters = () => {
            const q = searchInput.value.trim().toLowerCase();
            const selectedSup = supplierFilter.value;

            const filtered = orders.filter((o) => {
                const matchText = `зк-${o.order_id}`.includes(q) || o.material_name.toLowerCase().includes(q);
                const matchSup = selectedSup === 'all' || o.supplier_name === selectedSup;
                return matchText && matchSup;
            });

            renderOrdersTable(tbody, filtered, isAdmin);
        };

        // Удаление заказа (доступно только роли admin)
        tbody.addEventListener('click', async (e) => {
            const delBtn = e.target.closest('.btn-delete-order');
            if (!delBtn) return;

            const orderId = Number(delBtn.dataset.id);
            if (!confirm(`Удалить заказ ЗК-${orderId} из базы данных?`)) return;

            delBtn.disabled = true;
            try {
                await deleteOrder(orderId);
                orders = orders.filter((o) => Number(o.order_id) !== orderId);
                applyFilters();
                showToast(`Заказ ЗК-${orderId} удален`, 'success');
            } catch (err) {
                showToast(err.message, 'error');
                delBtn.disabled = false;
            }
        });

        searchInput.addEventListener('input', applyFilters);
        supplierFilter.addEventListener('change', applyFilters);
        applyFilters();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function initCreatePage(currentUser) {
    const form = document.getElementById('create-order-form');
    if (!form) return;

    if (!currentUser) {
        showToast('Для сохранения заказа в БД необходимо войти в систему', 'info');
    }

    try {
        const catalogs = await fetchCatalogs();
        const matSelect = form.elements['material_id'];
        const supSelect = form.elements['supplier_id'];

        catalogs.materials.forEach((m) => {
            const opt = document.createElement('option');
            opt.value = m.material_id;
            opt.textContent = `${m.material_name} (${m.unit})`;
            matSelect.appendChild(opt);
        });

        catalogs.suppliers.forEach((s) => {
            const opt = document.createElement('option');
            opt.value = s.supplier_id;
            opt.textContent = `${s.supplier_name} (надежность: ${Math.round(s.reliability_index * 100)}%)`;
            supSelect.appendChild(opt);
        });

        initCreateOrderForm(form, catalogs.links);

        const urlParams = new URLSearchParams(window.location.search);
        const presetSupplierId = urlParams.get('supplier_id');
        const presetMaterialId = urlParams.get('material_id');

        if (presetSupplierId) supSelect.value = presetSupplierId;
        if (presetMaterialId) matSelect.value = presetMaterialId;
        if (presetSupplierId || presetMaterialId) {
            supSelect.dispatchEvent(new Event('change'));
        }
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function initSuppliersPage() {
    const grid = document.getElementById('suppliers-grid');
    const onlyFav = document.getElementById('only-favorites');
    if (!grid) return;

    try {
        const suppliers = await fetchSuppliers();

        const updateView = () => {
            const favs = getFavoriteSuppliers();
            const list = onlyFav?.checked
                ? suppliers.filter((s) => favs.includes(Number(s.supplier_id)))
                : suppliers;
            renderSuppliersGrid(grid, list, favs);
        };

        grid.addEventListener('click', (e) => {
            const btn = e.target.closest('.btn-fav');
            if (!btn) return;
            const added = toggleFavoriteSupplier(btn.dataset.id);
            showToast(added ? 'Поставщик добавлен в избранное' : 'Удален из избранного', 'info');
            updateView();
        });

        onlyFav?.addEventListener('change', updateView);
        updateView();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    const currentUser = await initAuthHeader();
    initLoginPage();
    initDashboard();
    initOrdersPage(currentUser);
    initCreatePage(currentUser);
    initSuppliersPage();
});