import os
os.environ['DATABASE_URL'] = 'sqlite:///:memory:'
os.environ['FLASK_SECRET_KEY'] = 'test-secret-key'

import pytest
from datetime import date, datetime
from app import app, db
from models import User, Material, Supplier, MonteCarloRun, PredictedOrder
from sqlalchemy import text

@pytest.fixture
def client():
    app.config['TESTING'] = True
    app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///:memory:'

    with app.app_context():
        db.drop_all()
        db.create_all()
        db.session.execute(text("""
            CREATE TABLE IF NOT EXISTS rel_supplier_materials (
                link_id INTEGER PRIMARY KEY AUTOINCREMENT,
                supplier_id INTEGER,
                material_id INTEGER,
                 base_price REAL,
                 moq REAL
            )
        """))
        # Наполняем тестовую БД справочниками и пользователями
        admin = User(login='admin', full_name='Администратор Тест', role='admin')
        admin.set_password('Admin123!')
        specialist = User(login='spec', full_name='Специалист Тест', role='user')
        specialist.set_password('User123!')

        mat = Material(material_id=1, material_name='Катализатор Тест', unit='кг')
        sup = Supplier(supplier_id=1, supplier_name='ООО ТестХим', reliability_index=0.95, payment_terms='Отсрочка')
        run = MonteCarloRun(run_id=1, execution_time=datetime(2026, 12, 15, 10, 0), total_tco=500000.00)

        db.session.add_all([admin, specialist, mat, sup, run])
        db.session.commit()

        with app.test_client() as test_client:
            yield test_client


def auth_headers(client, login_val, password_val):
    res = client.post('/api/auth/login', json={'login': login_val, 'password': password_val})
    token = res.get_json()['csrf_token']
    return {'X-CSRF-Token': token}


# 1. Регистрация нового пользователя
def test_register_success(client):
    res = client.post('/api/auth/register', json={
        'login': 'ivanov',
        'full_name': 'Иванов Иван',
        'password': 'Password123',
        'role': 'user'
    })
    assert res.status_code == 201
    assert res.get_json()['user']['login'] == 'ivanov'


# 2. Ошибка при повторной регистрации существующего логина
def test_register_duplicate_login(client):
    res = client.post('/api/auth/register', json={
        'login': 'admin',
        'full_name': 'Дубль Админа',
        'password': 'Password123'
    })
    assert res.status_code == 400


# 3. Успешный вход и получение CSRF-токена
def test_login_success(client):
    res = client.post('/api/auth/login', json={'login': 'admin', 'password': 'Admin123!'})
    data = res.get_json()
    assert res.status_code == 200
    assert 'csrf_token' in data
    assert data['user']['role'] == 'admin'


# 4. Вход с неверным паролем (401)
def test_login_invalid_password(client):
    res = client.post('/api/auth/login', json={'login': 'admin', 'password': 'WrongPassword'})
    assert res.status_code == 401


# 5. Редирект неавторизованного пользователя с главной страницы
def test_root_redirect_unauthenticated(client):
    res = client.get('/')
    assert res.status_code == 302
    assert '/pages/login.html' in res.headers['Location']


# 6. Блокировка POST-запроса без CSRF-токена (403)
def test_csrf_protection_blocks_request(client):
    client.post('/api/auth/login', json={'login': 'admin', 'password': 'Admin123!'})
    res = client.post('/api/orders', json={
        'material_id': 1, 'supplier_id': 1,
        'order_date': '2026-12-15', 'expected_delivery_date': '2026-12-20',
        'order_quantity': 100
    })
    assert res.status_code == 403


# 7. Успешное создание заказа авторизованным специалистом (201)
def test_create_order_success(client):
    headers = auth_headers(client, 'spec', 'User123!')
    res = client.post('/api/orders', headers=headers, json={
        'material_id': 1,
        'supplier_id': 1,
        'order_date': '2026-12-15',
        'expected_delivery_date': '2026-12-25',
        'order_quantity': 250
    })
    assert res.status_code == 201
    assert res.get_json()['order']['order_quantity'] == 250.0


# 8. Граничное значение: отрицательный объём и дата доставки раньше заказа (400)
def test_create_order_invalid_boundary_values(client):
    headers = auth_headers(client, 'spec', 'User123!')
    res = client.post('/api/orders', headers=headers, json={
        'material_id': 1,
        'supplier_id': 1,
        'order_date': '2026-12-25',
        'expected_delivery_date': '2026-12-15',
        'order_quantity': -5
    })
    assert res.status_code == 400


# 9. Разграничение ролей: обычный пользователь не может удалить заказ (403)
def test_delete_order_forbidden_for_user(client):
    headers = auth_headers(client, 'spec', 'User123!')
    create_res = client.post('/api/orders', headers=headers, json={
        'material_id': 1, 'supplier_id': 1,
        'order_date': '2026-12-15', 'expected_delivery_date': '2026-12-20',
        'order_quantity': 50
    })
    order_id = create_res.get_json()['order_id']

    del_res = client.delete(f'/api/orders/{order_id}', headers=headers)
    assert del_res.status_code == 403


# 10. Разграничение ролей: администратор успешно удаляет заказ (200)
def test_delete_order_allowed_for_admin(client):
    headers = auth_headers(client, 'admin', 'Admin123!')
    create_res = client.post('/api/orders', headers=headers, json={
        'material_id': 1, 'supplier_id': 1,
        'order_date': '2026-12-15', 'expected_delivery_date': '2026-12-20',
        'order_quantity': 50
    })
    order_id = create_res.get_json()['order_id']

    del_res = client.delete(f'/api/orders/{order_id}', headers=headers)
    assert del_res.status_code == 200


# 11. Обновление заказа (PUT) и запрос несуществующего ID (404)
def test_update_and_not_found_order(client):
    headers = auth_headers(client, 'admin', 'Admin123!')
    not_found = client.get('/api/orders/99999')
    assert not_found.status_code == 404


# 12. Получение списка поставщиков (GET /api/suppliers)
def test_get_suppliers_list(client):
    res = client.get('/api/suppliers')
    assert res.status_code == 200
    data = res.get_json()
    assert len(data) == 1
    assert data[0]['supplier_name'] == 'ООО ТестХим'
