from flask_sqlalchemy import SQLAlchemy
from werkzeug.security import generate_password_hash, check_password_hash

db = SQLAlchemy()


class User(db.Model):
    __tablename__ = 'sys_users'
    user_id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    login = db.Column(db.String(100), unique=True, nullable=False)
    full_name = db.Column(db.String(150), nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(20), nullable=False, default='user')

    def set_password(self, raw_password):
        self.password_hash = generate_password_hash(raw_password)

    def check_password(self, raw_password):
        return check_password_hash(self.password_hash, raw_password)

    def to_dict(self):
        return {
            'user_id': self.user_id,
            'login': self.login,
            'full_name': self.full_name,
            'role': self.role
        }


class Material(db.Model):
    __tablename__ = 'ref_materials'
    material_id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    material_name = db.Column(db.String(255), nullable=False)
    unit = db.Column(db.String(50), nullable=False)
    v_unit = db.Column(db.Numeric(12, 4), default=0)
    storage_cost_rate = db.Column(db.Numeric(12, 2), default=0)
    deficit_penalty_rate = db.Column(db.Numeric(15, 2), default=0)

    def to_dict(self):
        return {
            'material_id': self.material_id,
            'material_name': self.material_name,
            'unit': self.unit,
            'v_unit': float(self.v_unit),
            'storage_cost_rate': float(self.storage_cost_rate),
            'deficit_penalty_rate': float(self.deficit_penalty_rate)
        }


class Supplier(db.Model):
    __tablename__ = 'ref_suppliers'
    supplier_id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    supplier_name = db.Column(db.String(255), nullable=False)
    reliability_index = db.Column(db.Numeric(3, 2), nullable=False, default=1.00)
    payment_terms = db.Column(db.String(100))

    def to_dict(self):
        return {
            'supplier_id': self.supplier_id,
            'supplier_name': self.supplier_name,
            'reliability_index': float(self.reliability_index),
            'payment_terms': self.payment_terms
        }


class MonteCarloRun(db.Model):
    __tablename__ = 'out_monte_carlo_runs'
    run_id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    execution_time = db.Column(db.DateTime, nullable=False)
    total_tco = db.Column(db.Numeric(18, 2), nullable=False)


class PredictedOrder(db.Model):
    __tablename__ = 'out_predicted_orders'
    order_id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    run_id = db.Column(db.Integer, db.ForeignKey('out_monte_carlo_runs.run_id', ondelete='CASCADE'), nullable=False)
    material_id = db.Column(db.Integer, db.ForeignKey('ref_materials.material_id'), nullable=False)
    supplier_id = db.Column(db.Integer, db.ForeignKey('ref_suppliers.supplier_id'), nullable=False)
    order_date = db.Column(db.Date, nullable=False)
    expected_delivery_date = db.Column(db.Date, nullable=False)
    order_quantity = db.Column(db.Numeric(12, 2), nullable=False)

    material = db.relationship('Material', lazy='joined')
    supplier = db.relationship('Supplier', lazy='joined')

    def to_dict(self):
        return {
            'order_id': self.order_id,
            'run_id': self.run_id,
            'material_id': self.material_id,
            'material_name': self.material.material_name if self.material else None,
            'unit': self.material.unit if self.material else None,
            'supplier_id': self.supplier_id,
            'supplier_name': self.supplier.supplier_name if self.supplier else None,
            'order_date': self.order_date.isoformat(),
            'expected_delivery_date': self.expected_delivery_date.isoformat(),
            'order_quantity': float(self.order_quantity)
        }
