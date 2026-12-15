const express = require('express');
const mysql = require('mysql2/promise');
const path = require('path');

const app = express();
app.use(express.json());
// Раздаем ваши HTML, CSS и JS файлы напрямую
app.use(express.static(path.join(__dirname)));

// Пул подключений к базе MySQL в XAMPP
const pool = mysql.createPool({
    host: '127.0.0.1',
    user: 'root',
    password: '',
    database: 'sibur_supply_chain',
    waitForConnections: true,
    connectionLimit: 10
});

// 1. Дашборд: KPI и складские остатки
app.get('/api/dashboard', async (req, res) => {
    try {
        const [[kpi]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM out_predicted_orders) AS total_orders,
        (SELECT MIN(total_tco) FROM out_monte_carlo_runs) AS min_tco,
        (SELECT ROUND(SUM(current_stock) / SUM(max_capacity) * 100, 1) FROM in_warehouse_states) AS warehouse_fill_pct,
        (SELECT COUNT(DISTINCT material_id) FROM out_stock_dynamics WHERE deficit_probability > 0.05) AS risk_materials
    `);

        const [stocks] = await pool.query(`
      SELECT 
        ws.state_id, ws.enterprise_unit, ws.current_stock, ws.max_capacity,
        m.material_id, m.material_name, m.unit,
        COALESCE((SELECT MAX(sd.deficit_probability) FROM out_stock_dynamics sd WHERE sd.material_id = m.material_id), 0) AS max_deficit_prob
      FROM in_warehouse_states ws
      JOIN ref_materials m ON ws.material_id = m.material_id
      ORDER BY ws.enterprise_unit ASC, m.material_id ASC
    `);

        res.json({ kpi, stocks });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 2. Получение списка заказов
app.get('/api/orders', async (req, res) => {
    try {
        const [rows] = await pool.query(`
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
    `);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 3. Добавление нового заказа (INSERT SQL)
app.post('/api/orders', async (req, res) => {
    try {
        const { run_id, material_id, supplier_id, order_date, expected_delivery_date, order_quantity } = req.body;

        if (!material_id || !supplier_id || !order_date || !expected_delivery_date || !order_quantity) {
            return res.status(400).json({ error: 'Заполните все обязательные поля' });
        }

        let activeRunId = run_id;
        if (!activeRunId) {
            const [[row]] = await pool.query('SELECT MAX(run_id) AS max_id FROM out_monte_carlo_runs');
            activeRunId = row.max_id;
        }

        const [result] = await pool.query(
            `INSERT INTO out_predicted_orders 
       (run_id, material_id, supplier_id, order_date, expected_delivery_date, order_quantity) 
       VALUES (?, ?, ?, ?, ?, ?)`,
            [activeRunId, material_id, supplier_id, order_date, expected_delivery_date, order_quantity]
        );

        res.json({ success: true, order_id: result.insertId });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 4. Поставщики и их позиции МТР
app.get('/api/suppliers', async (req, res) => {
    try {
        const [suppliers] = await pool.query('SELECT * FROM ref_suppliers ORDER BY reliability_index DESC');
        const [links] = await pool.query(`
      SELECT rsm.*, m.material_name, m.unit 
      FROM rel_supplier_materials rsm
      JOIN ref_materials m ON rsm.material_id = m.material_id
    `);

        const data = suppliers.map(sup => ({
            ...sup,
            materials: links.filter(l => l.supplier_id === sup.supplier_id)
        }));

        res.json(data);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 5. Справочники для формы создания заказа
app.get('/api/catalogs', async (req, res) => {
    try {
        const [materials] = await pool.query('SELECT material_id, material_name, unit FROM ref_materials');
        const [suppliers] = await pool.query('SELECT supplier_id, supplier_name, reliability_index FROM ref_suppliers');
        const [links] = await pool.query('SELECT supplier_id, material_id, base_price, moq FROM rel_supplier_materials');
        const [runs] = await pool.query('SELECT run_id, execution_time, total_tco FROM out_monte_carlo_runs ORDER BY run_id DESC LIMIT 20');

        res.json({ materials, suppliers, links, runs });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.listen(3000, () => {
    console.log('Сервер запущен: http://localhost:3000/index.html');
});