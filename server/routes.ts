import type { Express } from "express";
import type { Server } from "http";
import { storage } from "./storage";
import { insertStudySchema } from "@shared/schema";

export async function registerRoutes(httpServer: Server, app: Express) {
  app.get("/api/studies", (req, res) => {
    const studies = storage.getStudies();
    res.json(studies);
  });

  app.get("/api/studies/:id", (req, res) => {
    const id = parseInt(req.params.id);
    const study = storage.getStudy(id);
    if (!study) return res.status(404).json({ error: "Study not found" });
    res.json(study);
  });

  app.post("/api/studies", (req, res) => {
    const result = insertStudySchema.safeParse(req.body);
    if (!result.success) return res.status(400).json({ error: result.error });
    const study = storage.createStudy(result.data);
    res.status(201).json(study);
  });

  app.delete("/api/studies/:id", (req, res) => {
    const id = parseInt(req.params.id);
    storage.deleteStudy(id);
    res.status(204).send();
  });
}
