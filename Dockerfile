FROM node:20-alpine

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy source code and config files
COPY . .

# Expose ports for API and Playground
EXPOSE 3000 4111

# Set environment variables
ENV HOST=0.0.0.0
ENV PORT=4111

# Use dev mode to serve the playground (dev mode includes the playground interface)
CMD ["sh", "-c", "HOST=0.0.0.0 npm run dev"]