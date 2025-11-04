# Cravings Agent Documentation

This document provides a comprehensive overview of the Cravings project for the Gemini agent.

## Project Overview

Cravings is a modern, feature-rich web application designed to help users discover and explore new restaurants and dishes. It provides a seamless and engaging user experience, allowing users to browse menus, view ratings, and get personalized recommendations.

## Technology Stack

The Cravings application is built with a modern technology stack, ensuring high performance, scalability, and a great developer experience.

- **Frontend:**
  - **Framework:** Next.js (React)
  - **Styling:** Tailwind CSS
  - **UI Components:** Radix UI, Shadcn UI
  - **State Management:** Zustand
  - **Data Fetching:** React Query

- **Backend:**
  - **GraphQL API:** Hasura
  - **Database:** PostgreSQL (managed by Hasura)
  - **Authentication:** Firebase Authentication

- **Development Tools:**
  - **Package Manager:** Bun
  - **Linting:** ESLint
  - **Code Generation:** GraphQL Code Generator

## Project Structure

The project is organized into the following key directories:

- **`/src`**: Contains the main source code for the application.
  - **`/src/app`**: The main application routes, following the Next.js App Router structure.
  - **`/src/components`**: Reusable UI components.
  - **`/src/lib`**: Utility functions and helper modules.
  - **`/src/hooks`**: Custom React hooks.
  - **`/src/store`**: Zustand stores for state management.
  - **`/src/types`**: TypeScript type definitions.
- **`/public`**: Static assets, such as images and fonts.
- **`/hasura`**: Configuration for the Hasura GraphQL engine.
  - **`/hasura/migrations`**: Database schema migrations.
  - **`/hasura/metadata`**: Hasura metadata, including table relationships and permissions.

## Getting Started

To get the project up and running locally, follow these steps:

1.  **Install Dependencies:**
    ```bash
    bun install
    ```

2.  **Set Up Environment Variables:**
    Create a `.env.local` file in the root of the project and add the necessary environment variables. You can use `.env.example` as a template.

3.  **Run the Development Server:**
    ```bash
    bun run dev
    ```

## GraphQL and Hasura

The backend is powered by Hasura, which provides a real-time GraphQL API over a PostgreSQL database.

-   **Hasura Console:** To manage the database schema, relationships, and permissions, you can use the Hasura console.
-   **Migrations:** Database schema changes are managed through migrations located in the `/hasura/migrations` directory.
-   **GraphQL Codegen:** After making changes to the GraphQL schema, run the following command to update the generated TypeScript types and React Query hooks:
    ```bash
    bun run codegen
    ```

## Coding Style

To maintain a consistent and readable codebase, please adhere to the following coding style guidelines:

-   **Follow the existing coding style.**
-   **Use TypeScript for all new code.**
-   **Write clear and concise component names.**
-   **Keep components small and focused on a single responsibility.**
-   **Add comments to explain complex or non-obvious code.**
