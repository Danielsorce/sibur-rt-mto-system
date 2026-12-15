import os
import secrets
from functools import wraps
from datetime import date
from flask import Flask, request, jsonify, send_from_directory, session, redirect
from sqlalchemy import func, text
from dotenv import load_dotenv
from models import db, User, Material, Supplier, PredictedOrder, MonteCarloRun

load_dotenv()
BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))

app = Flask(__name__, static_folder=BASE_DIR, static_url_path='')
app.config['SECRET_KEY'] = os.environ.get('FLASK_SECRET_KEY', 'dev-fallback-key')
app.config['SQLALCHEMY_DATABASE_URI'] = os.environ.get(
    'DATABASE_URL',
    'mysql+pymysql://root:@127.0.0.1:3306/sibur_supply_chain?charset=utf8mb4')
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['JSON_AS_ASCII'] = False
app.config['SESSION_COOKIE_HTTPONLY'] = True
app.config['SESSION_COOKIE_SAMESITE'] = 'Lax'

db.init_app(app)

with app.app_context():
    db.create_all()
    if not User.query.first():
        admin = User(login='admin', full_name='Администратор МТО (СИБУР-РТ)', role='admin')
        admin.set_password('Admin123!')
        db.session.add(admin)
        db.session.commit()


def login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if 'user_id' not in session:
            return jsonify({'error': 'Требуется авторизация в системе'}), 401
        return f(*args, **kwargs)
    return decorated


def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if 'user_id' not in session:
            return jsonify({'error': 'Требуется авторизация в системе'}), 401
        if session.get('role') != 'admin':
            return jsonify({'error': 'Недостаточно прав. Действие доступно только администратору'}), 403
        return f(*args, **kwargs)
    return decorated


@app.before_request
def verify_csrf():
    if request.method in ('POST', 'PUT', 'DELETE') and request.path.startswith('/api/'):
        if request.path in ('/api/auth/login', '/api/auth/register'):
            return
        client_token = request.headers.get('X-CSRF-Token')
        server_token = session.get('csrf_token')
        if not server_token or client_token != server_token:
            return jsonify({'error': 'Ошибка безопасности: недействительный CSRF-токен'}), 403


@app.route('/')
def serve_index():
    if 'user_id' not in session:
        return redirect('/pages/login.html')
    return send_from_directory(BASE_DIR, 'index.html')


# ==========================================
# АУТЕНТИФИКАЦИЯ (/api/auth)
# ==========================================

@app.route('/api/auth/register', methods=['POST'])
def register():
    data = request.get_json(silent=True) or {}
    login_val = (data.get('login') or '').strip()
    full_name = (data.get('full_name') or '').strip()
    password = data.get('password') or ''
    role = data.get('role') if data.get('role') in ('admin', 'user') else 'user'

    if len(login_val) < 3 or len(full_name) < 3 or len(password) < 6:
        return jsonify({'error': 'Логин/ФИО от 3 символов, пароль от 6 символов'}), 400

    if User.query.filter_by(login=login_val).first():
        return jsonify({'error': 'Пользователь с таким логином уже существует'}), 400

    user = User(login=login_val, full_name=full_name, role=role)
    user.set_password(password)
    db.session.add(user)
    db.session.commit()

    return jsonify({'message': 'Регистрация выполнена успешно', 'user': user.to_dict()}), 201


@app.route('/api/auth/login', methods=['POST'])
def login():
    data = request.get_json(silent=True) or {}
    login_val = (data.get('login') or '').strip()
    password = data.get('password') or ''

    user = User.query.filter_by(login=login_val).first()
    if not user or not user.check_password(password):
        return jsonify({'error': 'Неверный логин или пароль'}), 401

    session.clear()
    session['user_id'] = user.user_id
    session['role'] = user.role
    session['csrf_token'] = secrets.token_hex(32)

    return jsonify({
        'message': 'Вход выполнен',
        'user': user.to_dict(),
        'csrf_token': session['csrf_token']
    }), 200


@app.route('/api/auth/logout', methods=['POST'])
@login_required
def logout():
    session.clear()
    return jsonify({'message': 'Вы вышли из системы'}), 200


@app.route('/api/auth/me', methods=['GET'])
def current_user():
    if 'user_id' not in session:
        return jsonify({'authenticated': False}), 200
    user = db.session.get(User, session['user_id'])
    if not user:
        session.clear()
        return jsonify({'authenticated': False}), 200
    return jsonify({
        'authenticated': True,
        'user': user.to_dict(),
        'csrf_token': session.get('csrf_token')
    }), 200


# ==========================================
# ДАШБОРД И СПРАВОЧНИКИ
# ==========================================

@app.route('/api/dashboard', methods=['GET'])
def get_dashboard():
    kpi_row = db.session.execute(text("""
                                      SELECT
                                              (SELECT COUNT(*) FROM out_predicted_orders) AS total_orders,
                                              (SELECT MIN(total_tco) FROM out_monte_carlo_runs) AS min_tco,
                                              (SELECT ROUND(SUM(current_stock) / SUM(max_capacity) * 100, 1) FROM in_warehouse_states) AS warehouse_fill_pct,
                                              (SELECT COUNT(DISTINCT material_id) FROM out_stock_dynamics WHERE deficit_probability > 0.05) AS risk_materials
                                      """)).mappings().first()

    stocks = db.session.execute(text("""
                                     SELECT
                                         ws.state_id, ws.enterprise_unit, ws.current_stock, ws.max_capacity,
                                         m.material_id, m.material_name, m.unit,
                                         COALESCE((SELECT MAX(sd.deficit_probability) FROM out_stock_dynamics sd WHERE sd.material_id = m.material_id), 0) AS max_deficit_prob
                                     FROM in_warehouse_states ws
                                              JOIN ref_materials m ON ws.material_id = m.material_id
                                     ORDER BY ws.enterprise_unit ASC, m.material_id ASC
                                     """)).mappings().all()

    return jsonify({
        'kpi': dict(kpi_row),
        'stocks': [dict(s) for s in stocks]
    }), 200


@app.route('/api/catalogs', methods=['GET'])
def get_catalogs():
    materials = [m.to_dict() for m in Material.query.all()]
    suppliers = [s.to_dict() for s in Supplier.query.all()]
    links = db.session.execute(text("SELECT supplier_id, material_id, base_price, moq FROM rel_supplier_materials")).mappings().all()
    return jsonify({
        'materials': materials,
        'suppliers': suppliers,
        'links': [dict(l) for l in links]
    }), 200


# ==========================================
# ЗАКАЗЫ (CRUD)
# ==========================================

@app.route('/api/orders', methods=['GET'])
def get_orders():
    rows = db.session.execute(text("""
                                   SELECT
                                       po.order_id, po.run_id, po.order_date, po.expected_delivery_date, po.order_quantity,
                                       m.material_id, m.material_name, m.unit,
                                       s.supplier_id, s.supplier_name,
                                       (po.order_quantity * COALESCE(rsm.base_price, 0)) AS total_cost
                                   FROM out_predicted_orders po
                                            JOIN ref_materials m ON po.material_id = m.material_id
                                            JOIN ref_suppliers s ON po.supplier_id = s.supplier_id
                                            LEFT JOIN rel_supplier_materials rsm
                                                      ON rsm.material_id = po.material_id AND rsm.supplier_id = po.supplier_id
                                   ORDER BY po.order_date DESC, po.order_id DESC
                                   """)).mappings().all()

    result = []
    for r in rows:
        item = dict(r)
        item['order_date'] = str(item['order_date'])
        item['expected_delivery_date'] = str(item['expected_delivery_date'])
        result.append(item)
    return jsonify(result), 200


@app.route('/api/orders/<int:order_id>', methods=['GET'])
def get_order_by_id(order_id):
    order = db.session.get(PredictedOrder, order_id)
    if not order:
        return jsonify({'error': f'Заказ с ID {order_id} не найден'}), 404
    return jsonify(order.to_dict()), 200


@app.route('/api/orders', methods=['POST'])
@login_required
def create_order():
    data = request.get_json(silent=True) or {}
    required = ['material_id', 'supplier_id', 'order_date', 'expected_delivery_date', 'order_quantity']
    if any(not data.get(field) for field in required):
        return jsonify({'error': 'Не заполнены обязательные поля'}), 400

    try:
        ord_date = date.fromisoformat(data['order_date'])
        del_date = date.fromisoformat(data['expected_delivery_date'])
        qty = float(data['order_quantity'])
    except ValueError:
        return jsonify({'error': 'Некорректный формат даты (YYYY-MM-DD) или числа'}), 400

    if qty <= 0:
        return jsonify({'error': 'Объем закупки должен быть больше 0'}), 400
    if del_date < ord_date:
        return jsonify({'error': 'Дата прибытия не может быть раньше даты заказа'}), 400

    if not db.session.get(Material, int(data['material_id'])) or not db.session.get(Supplier, int(data['supplier_id'])):
        return jsonify({'error': 'Указанный material_id или supplier_id не существует в справочнике'}), 400

    active_run_id = db.session.query(func.max(MonteCarloRun.run_id)).scalar() or 1

    new_order = PredictedOrder(
        run_id=active_run_id,
        material_id=int(data['material_id']),
        supplier_id=int(data['supplier_id']),
        order_date=ord_date,
        expected_delivery_date=del_date,
        order_quantity=qty
    )
    db.session.add(new_order)
    db.session.commit()
    return jsonify({'message': 'Заказ создан', 'order_id': new_order.order_id, 'order': new_order.to_dict()}), 201


@app.route('/api/orders/<int:order_id>', methods=['PUT'])
@login_required
def update_order(order_id):
    order = db.session.get(PredictedOrder, order_id)
    if not order:
        return jsonify({'error': f'Заказ с ID {order_id} не найден'}), 404

    data = request.get_json(silent=True) or {}
    try:
        if 'order_quantity' in data:
            qty = float(data['order_quantity'])
            if qty <= 0:
                return jsonify({'error': 'Объем закупки должен быть больше 0'}), 400
            order.order_quantity = qty

        if 'order_date' in data:
            order.order_date = date.fromisoformat(data['order_date'])
        if 'expected_delivery_date' in data:
            order.expected_delivery_date = date.fromisoformat(data['expected_delivery_date'])
        if order.expected_delivery_date < order.order_date:
            return jsonify({'error': 'Дата прибытия не может быть раньше даты заказа'}), 400

        if 'supplier_id' in data:
            if not db.session.get(Supplier, int(data['supplier_id'])):
                return jsonify({'error': 'Поставщик не найден'}), 400
        order.supplier_id = int(data['supplier_id'])
        db.session.commit()
        return jsonify({'message': 'Заказ обновлен', 'order': order.to_dict()}), 200
    except ValueError:
        return jsonify({'error': 'Некорректные данные для обновления'}), 400

@app.route('/api/orders/<int:order_id>', methods=['DELETE'])
@admin_required
def delete_order(order_id):
    order = db.session.get(PredictedOrder, order_id)
    if not order:
        return jsonify({'error': f'Заказ с ID {order_id} не найден'}), 404

    db.session.delete(order)
    db.session.commit()
    return jsonify({'message': f'Заказ ЗК-{order_id} удален'}), 200


# ==========================================
# ПОСТАВЩИКИ (CRUD)
# ==========================================

@app.route('/api/suppliers', methods=['GET'])
def get_suppliers():
    suppliers = Supplier.query.order_by(Supplier.reliability_index.desc()).all()
    links = db.session.execute(text("""
                                    SELECT rsm.*, m.material_name, m.unit
                                    FROM rel_supplier_materials rsm
                                             JOIN ref_materials m ON rsm.material_id = m.material_id
                                    """)).mappings().all()

    result = []
    for s in suppliers:
        s_dict = s.to_dict()
        s_dict['materials'] = [dict(l) for l in links if l['supplier_id'] == s.supplier_id]
        result.append(s_dict)
    return jsonify(result), 200


@app.route('/api/suppliers/<int:supplier_id>', methods=['GET'])
def get_supplier_by_id(supplier_id):
    supplier = db.session.get(Supplier, supplier_id)
    if not supplier:
        return jsonify({'error': f'Поставщик с ID {supplier_id} не найден'}), 404
    return jsonify(supplier.to_dict()), 200


@app.route('/api/suppliers', methods=['POST'])
@admin_required
def create_supplier():
    data = request.get_json(silent=True) or {}
    if not data.get('supplier_name'):
        return jsonify({'error': 'Укажите наименование поставщика (supplier_name)'}), 400

    try:
        rel = float(data.get('reliability_index', 1.0))
    except ValueError:
        return jsonify({'error': 'Индекс надежности должен быть числом'}), 400

    if not (0.0 <= rel <= 1.0):
        return jsonify({'error': 'Индекс надежности должен быть в диапазоне от 0.00 до 1.00'}), 400

    supplier = Supplier(
        supplier_name=data['supplier_name'].strip(),
        reliability_index=rel,
        payment_terms=data.get('payment_terms', 'По факту поставки')
    )
    db.session.add(supplier)
    db.session.commit()
    return jsonify({'message': 'Поставщик добавлен', 'supplier': supplier.to_dict()}), 201


@app.route('/api/suppliers/<int:supplier_id>', methods=['PUT'])
@admin_required
def update_supplier(supplier_id):
    supplier = db.session.get(Supplier, supplier_id)
    if not supplier:
        return jsonify({'error': f'Поставщик с ID {supplier_id} не найден'}), 404

    data = request.get_json(silent=True) or {}
    if 'supplier_name' in data and data['supplier_name'].strip():
        supplier.supplier_name = data['supplier_name'].strip()
    if 'payment_terms' in data:
        supplier.payment_terms = data['payment_terms']
    if 'reliability_index' in data:
        try:
            rel = float(data['reliability_index'])
            if not (0.0 <= rel <= 1.0):
                return jsonify({'error': 'Индекс надежности должен быть от 0.00 до 1.00'}), 400
            supplier.reliability_index = rel
        except ValueError:
            return jsonify({'error': 'Некорректное значение reliability_index'}), 400

    db.session.commit()
    return jsonify({'message': 'Данные поставщика обновлены', 'supplier': supplier.to_dict()}), 200


@app.route('/api/suppliers/<int:supplier_id>', methods=['DELETE'])
@admin_required
def delete_supplier(supplier_id):
    supplier = db.session.get(Supplier, supplier_id)
    if not supplier:
        return jsonify({'error': f'Поставщик с ID {supplier_id} не найден'}), 404

    if PredictedOrder.query.filter_by(supplier_id=supplier_id).first():
        return jsonify({'error': 'Нельзя удалить поставщика, по которому есть заказы в БД'}), 400

    db.session.delete(supplier)
    db.session.commit()
    return jsonify({'message': f'Поставщик ID {supplier_id} удален'}), 200


@app.errorhandler(500)
def internal_error(error):
    db.session.rollback()
    return jsonify({'error': 'Внутренняя ошибка сервера'}), 500


if __name__ == '__main__':
    app.run(host='127.0.0.1', port=5000, debug=True)
