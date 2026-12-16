.PHONY: dev-backend dev-frontend build-frontend build-backend build test clean

dev-backend:
	cd backend && go run ./cmd/server

dev-frontend:
	cd frontend && npm run dev

build-frontend:
	cd frontend && npm run build

build-backend:
	cd backend && go build -o ../bin/infinity-memories ./cmd/server

build: build-frontend build-backend

test:
	cd backend && go test ./...

clean:
	rm -rf bin backend/web/dist/*
