import { bigint, boolean, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const songs = pgTable('songs', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  originalName: text('original_name').notNull(),
  filename: text('filename').notNull().unique(),
  blobUrl: text('blob_url'),
  size: bigint('size', { mode: 'number' }).notNull().default(0),
  mimeType: text('mime_type').notNull().default('application/octet-stream'),
  mediaType: text('media_type').notNull().default('audio'),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
  source: text('source').notNull().default('upload'),
  sourceUrl: text('source_url'),
  favorite: boolean('favorite').notNull().default(false),
  duration: integer('duration'),
  notes: text('notes'),
  sortOrder: integer('sort_order'),
});

export const aiMemory = pgTable('ai_memory', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  tags: jsonb('tags').notNull().default([]),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
