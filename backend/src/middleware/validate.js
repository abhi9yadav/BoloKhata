/**
 * Validates request body, query, and params against provided Zod schemas.
 * Stores parsed values on req.validated (and updates req.body) to remain compatible with Express 5,
 * where req.query is a read-only getter.
 */
export function validateRequest(schemas) {
  return (req, _res, next) => {
    try {
      const validated = {};
      if (schemas.params) {
        validated.params = schemas.params.parse(req.params);
      }
      if (schemas.query) {
        validated.query = schemas.query.parse(req.query);
      }
      if (schemas.body) {
        validated.body = schemas.body.parse(req.body);
        req.body = validated.body;
      }
      req.validated = validated;
      next();
    } catch (error) {
      next(error);
    }
  };
}
