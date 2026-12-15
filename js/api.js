let csrfToken = sessionStorage.getItem('sibur_csrf_token') || '';

export function setCsrfToken(token) {
    csrfToken = token || '';
    if (token) {
        sessionStorage.setItem('sibur_csrf_token', token);
    } else {
        sessionStorage.removeItem('sibur_csrf_token');
    }
}

async function apiRequest(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
    }
    if (['POST', 'PUT', 'DELETE'].includes((options.method || 'GET').toUpperCase()) && csrfToken) {
        headers['X-CSRF-Token'] = csrfToken;
    }

    let response;
    try {
        response = await fetch(url, {
            ...options,
            headers,
            credentials: 'same-origin'
        });
    } catch {
        throw new Error('Ошибка сети: сервер Flask недоступен. Проверьте подключение.');
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(data.error || `Ошибка сервера (${response.status})`);
    }
    return data;
}

// Аутентификация и сессии
export const fetchCurrentUser = () => apiRequest('/api/auth/me');
export const loginUser = (payload) => apiRequest('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) });
export const registerUser = (payload) => apiRequest('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) });
export const logoutUser = () => apiRequest('/api/auth/logout', { method: 'POST' });

// Данные ИС МТО и CRUD-операции
export const fetchDashboardData = () => apiRequest('/api/dashboard');
export const fetchCatalogs = () => apiRequest('/api/catalogs');
export const fetchOrders = () => apiRequest('/api/orders');
export const createOrder = (payload) => apiRequest('/api/orders', { method: 'POST', body: JSON.stringify(payload) });
export const deleteOrder = (id) => apiRequest(`/api/orders/${id}`, { method: 'DELETE' });
export const fetchSuppliers = () => apiRequest('/api/suppliers');