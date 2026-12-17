import {
  createProduct,
  getProductById,
  listProducts,
  restockProduct,
  softDeleteProduct,
  updateProduct,
} from './products.service.js';

export async function getProducts(req, res) {
  const filters = req.validated?.query ?? {};
  const { products, meta } = await listProducts(filters);
  return res.status(200).json({
    success: true,
    data: products,
    meta,
  });
}

export async function getProduct(req, res) {
  const { id } = req.validated.params;
  const product = await getProductById(id);
  return res.status(200).json({
    success: true,
    data: product,
  });
}

export async function postProduct(req, res) {
  const product = await createProduct(req.validated.body);
  return res.status(201).json({
    success: true,
    data: product,
  });
}

export async function patchProduct(req, res) {
  const { id } = req.validated.params;
  const product = await updateProduct(id, req.validated.body);
  return res.status(200).json({
    success: true,
    data: product,
  });
}

export async function deleteProduct(req, res) {
  const { id } = req.validated.params;
  const product = await softDeleteProduct(id);
  return res.status(200).json({
    success: true,
    data: product,
  });
}

export async function postRestockProduct(req, res) {
  const { id } = req.validated.params;
  const result = await restockProduct(id, req.validated.body);
  return res.status(200).json({
    success: true,
    data: result,
  });
}
