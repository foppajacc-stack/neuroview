import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import * as schema from "@shared/schema";
import { studies } from "@shared/schema";
import type { InsertStudy, Study } from "@shared/schema";
import { eq } from "drizzle-orm";

const sqlite = new Database("neuroview.db");
const db = drizzle(sqlite, { schema });

// Create tables
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS studies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    patient_id TEXT NOT NULL,
    study_date TEXT NOT NULL,
    modality TEXT NOT NULL DEFAULT 'MRI',
    description TEXT,
    slice_count INTEGER NOT NULL DEFAULT 0,
    uploaded_at TEXT NOT NULL
  )
`);

export interface IStorage {
  getStudies(): Study[];
  getStudy(id: number): Study | undefined;
  createStudy(study: InsertStudy): Study;
  deleteStudy(id: number): void;
}

export class Storage implements IStorage {
  getStudies(): Study[] {
    return db.select().from(studies).all();
  }

  getStudy(id: number): Study | undefined {
    return db.select().from(studies).where(eq(studies.id, id)).get();
  }

  createStudy(study: InsertStudy): Study {
    return db.insert(studies).values(study).returning().get();
  }

  deleteStudy(id: number): void {
    db.delete(studies).where(eq(studies.id, id)).run();
  }
}

export const storage = new Storage();
