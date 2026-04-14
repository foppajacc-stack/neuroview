import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const studies = sqliteTable("studies", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  patientId: text("patient_id").notNull(),
  studyDate: text("study_date").notNull(),
  modality: text("modality").notNull().default("MRI"),
  description: text("description"),
  sliceCount: integer("slice_count").notNull().default(0),
  uploadedAt: text("uploaded_at").notNull(),
});

export const insertStudySchema = createInsertSchema(studies).omit({ id: true });
export type InsertStudy = z.infer<typeof insertStudySchema>;
export type Study = typeof studies.$inferSelect;
