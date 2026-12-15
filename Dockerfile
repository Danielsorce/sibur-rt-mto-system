FROM python:3.11-slim

WORKDIR /app
COPY flask-backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
WORKDIR /app/flask-backend

EXPOSE 5000
CMD ["python", "wsgi.py"]