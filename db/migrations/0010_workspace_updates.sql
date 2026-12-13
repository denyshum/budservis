CREATE FUNCTION notify_workspace_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('budservis_workspace', '');
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER workspace_changed AFTER INSERT OR UPDATE OR DELETE ON "requests"
FOR EACH ROW EXECUTE FUNCTION notify_workspace_change();
--> statement-breakpoint
CREATE TRIGGER workspace_changed AFTER INSERT OR UPDATE OR DELETE ON "works"
FOR EACH ROW EXECUTE FUNCTION notify_workspace_change();
--> statement-breakpoint
CREATE TRIGGER workspace_changed AFTER INSERT OR UPDATE OR DELETE ON "request_questions"
FOR EACH ROW EXECUTE FUNCTION notify_workspace_change();
--> statement-breakpoint
CREATE TRIGGER workspace_changed AFTER INSERT OR UPDATE OR DELETE ON "users"
FOR EACH ROW EXECUTE FUNCTION notify_workspace_change();
