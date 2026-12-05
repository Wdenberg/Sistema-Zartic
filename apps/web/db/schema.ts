import { integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const processRuns=sqliteTable('process_runs',{
 ownerId:text('owner_id').notNull(),id:text('id').notNull(),sector:text('sector').notNull(),payload:text('payload').notNull(),revision:integer('revision').notNull().default(1),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull()
},t=>[primaryKey({columns:[t.ownerId,t.id]})]);
export const processFiles=sqliteTable('process_files',{
 ownerId:text('owner_id').notNull(),id:text('id').notNull(),runId:text('run_id').notNull(),stepId:text('step_id').notNull(),objectKey:text('object_key').notNull(),name:text('name').notNull(),mime:text('mime').notNull(),size:integer('size').notNull(),actor:text('actor').notNull(),createdAt:text('created_at').notNull()
},t=>[primaryKey({columns:[t.ownerId,t.id]})]);

export const systemWorkspaces=sqliteTable('system_workspaces',{
 ownerId:text('owner_id').primaryKey(),name:text('name').notNull(),email:text('email').notNull(),createdAt:text('created_at').notNull()
});
export const systemMembers=sqliteTable('system_members',{
 ownerId:text('owner_id').notNull(),id:text('id').notNull(),name:text('name').notNull(),email:text('email').notNull(),subjectId:text('subject_id'),status:text('status').notNull(),permissions:text('permissions').notNull(),revision:integer('revision').notNull().default(1),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull(),lastAccessAt:text('last_access_at')
},t=>[primaryKey({columns:[t.ownerId,t.id]}),uniqueIndex('system_members_owner_email').on(t.ownerId,t.email)]);
export const systemAccessAudit=sqliteTable('system_access_audit',{
 ownerId:text('owner_id').notNull(),id:text('id').notNull(),actorId:text('actor_id').notNull(),actorName:text('actor_name').notNull(),action:text('action').notNull(),targetName:text('target_name').notNull(),details:text('details').notNull(),createdAt:text('created_at').notNull()
},t=>[primaryKey({columns:[t.ownerId,t.id]})]);

export const customers=sqliteTable('customers',{
 ownerId:text('owner_id').notNull(),id:text('id').notNull(),name:text('name').notNull(),
 source:text('source').notNull(),sourceId:text('source_id'),document:text('document').notNull().default(''),
 active:integer('active').notNull().default(1),payload:text('payload').notNull(),updatedAt:text('updated_at').notNull()
},table=>[primaryKey({columns:[table.ownerId,table.id]})]);
export const integrationRecords=sqliteTable('integration_records',{
 ownerId:text('owner_id').notNull(),kind:text('kind').notNull(),id:text('id').notNull(),
 customerId:text('customer_id'),payload:text('payload').notNull(),updatedAt:text('updated_at').notNull()
},table=>[primaryKey({columns:[table.ownerId,table.kind,table.id]})]);
export const importHistory=sqliteTable('import_history',{
 ownerId:text('owner_id').notNull(),id:text('id').notNull(),kind:text('kind').notNull(),
 count:integer('count').notNull(),createdAt:text('created_at').notNull()
},table=>[primaryKey({columns:[table.ownerId,table.id]})]);
export const connectionSecrets=sqliteTable('connection_secrets',{
 ownerId:text('owner_id').notNull(),provider:text('provider').notNull(),
 sealed:text('sealed').notNull(),updatedAt:text('updated_at').notNull()
},table=>[primaryKey({columns:[table.ownerId,table.provider]})]);
export const syncState=sqliteTable('sync_state',{
 ownerId:text('owner_id').notNull(),resource:text('resource').notNull(),period:text('period').notNull(),
 status:text('status').notNull(),count:integer('count'),upstreamStatus:integer('upstream_status'),
 errorMessage:text('error_message'),updatedAt:text('updated_at').notNull()
},table=>[primaryKey({columns:[table.ownerId,table.resource,table.period]})]);

export const recordReviews=sqliteTable('record_reviews',{
 ownerId:text('owner_id').notNull(),kind:text('kind').notNull(),recordId:text('record_id').notNull(),customerId:text('customer_id').notNull(),payload:text('payload').notNull(),updatedAt:text('updated_at').notNull()
},table=>[primaryKey({columns:[table.ownerId,table.kind,table.recordId]})]);
export const reportNotes=sqliteTable('report_notes',{
 ownerId:text('owner_id').notNull(),customerId:text('customer_id').notNull(),startDate:text('start_date').notNull(),endDate:text('end_date').notNull(),payload:text('payload').notNull(),updatedAt:text('updated_at').notNull()
},table=>[primaryKey({columns:[table.ownerId,table.customerId,table.startDate,table.endDate]})]);

export const recruitmentItems=sqliteTable('recruitment_items',{
 ownerId:text('owner_id').notNull(),kind:text('kind').notNull(),id:text('id').notNull(),payload:text('payload').notNull(),revision:integer('revision').notNull().default(1),updatedAt:text('updated_at').notNull()
},t=>[primaryKey({columns:[t.ownerId,t.kind,t.id]})]);
