# Abaka AI Custom Annotation Platform

Each project definition drives an annotation queue, a worker editor and a reviewer view. Admins can build a project visually, edit the same draft as JSON, or import and export definitions without restarting the app. SQLite stores the definitions and work. The three demo projects each start with six items: original SAT booklet pages, synthesized conversations or written prompt/answer pairs.

## Run locally

Use Node.js **24.12+** and npm. From the extracted project directory, run:

```sh
npm run demo
```

This installs the locked dependencies, type-checks the source, prepares the practice booklet, builds the UI and starts the server at **http://127.0.0.1:3000**. The first install requires network access. No credentials, Docker, Python or separate database service are required. Stop with Ctrl+C.
