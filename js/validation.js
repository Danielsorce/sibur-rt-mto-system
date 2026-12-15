import { createOrder } from './api.js';
import { showToast } from './ui.js';

export function initCreateOrderForm(form, links) {
    const materialSelect = form.elements['material_id'];
    const supplierSelect = form.elements['supplier_id'];
    const qtyInput = form.elements['order_quantity'];
    const orderDateInput = form.elements['order_date'];
    const deliveryDateInput = form.elements['expected_delivery_date'];
    const moqHint = document.getElementById('moq-hint');
    const submitBtn = form.querySelector('button[type="submit"]');

    const updateMoqHint = () => {
        const link = links.find(
            (l) => Number(l.material_id) === Number(materialSelect.value) &&
                Number(l.supplier_id) === Number(supplierSelect.value)
        );
        if (moqHint) {
            moqHint.textContent = link
                ? `Минимальная партия (MOQ): ${link.moq} | Базовая цена: ${Number(link.base_price).toLocaleString('ru-RU')} ₽`
                : 'У данного поставщика нет прямой привязки к выбранному МТР в справочнике';
        }
    };

    materialSelect.addEventListener('change', updateMoqHint);
    supplierSelect.addEventListener('change', updateMoqHint);

    form.addEventListener('reset', () => {
        if (moqHint) {
            moqHint.textContent = 'Выберите МТР и поставщика для проверки минимальной партии (MOQ)';
        }
        window.history.replaceState({}, '', window.location.pathname);
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!materialSelect.value || !supplierSelect.value || Number(qtyInput.value) <= 0 || !orderDateInput.value || !deliveryDateInput.value) {
            showToast('Заполните все обязательные поля корректно', 'error');
            return;
        }

        if (deliveryDateInput.value < orderDateInput.value) {
            showToast('Дата прибытия не может быть раньше даты отправки заказа', 'error');
            return;
        }

        const link = links.find(
            (l) => Number(l.material_id) === Number(materialSelect.value) &&
                Number(l.supplier_id) === Number(supplierSelect.value)
        );
        if (link && Number(qtyInput.value) < Number(link.moq)) {
            showToast(`Объем закупки меньше минимальной партии поставщика (MOQ = ${link.moq})`, 'error');
            return;
        }

        const originalBtnText = submitBtn ? submitBtn.textContent : '';
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Сохранение в БД...';
        }

        try {
            const res = await createOrder({
                material_id: materialSelect.value,
                supplier_id: supplierSelect.value,
                order_date: orderDateInput.value,
                expected_delivery_date: deliveryDateInput.value,
                order_quantity: qtyInput.value
            });

            showToast(`Заказ ЗК-${res.order_id} успешно добавлен в БД!`, 'success');
            setTimeout(() => {
                window.location.href = 'requests.html';
            }, 900);
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = originalBtnText;
            }
        }
    });
}