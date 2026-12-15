import os
from waitress import serve
from app import app

if __name__ == '__main__':
    host = os.environ.get('APP_HOST', '0.0.0.0')
    port = int(os.environ.get('APP_PORT', 5000))
    print(f'Production-сервер Waitress запущен на http://{host}:{port}')
    serve(app, host=host, port=port, threads=4)