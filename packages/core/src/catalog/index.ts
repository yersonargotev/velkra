/**
 * The catalog: the Store's Products and the Categories that group them. Any
 * User creates, edits, and duplicates Products; the Administrator manages
 * Categories and alone sets Reference Prices.
 */
export {
  type Category,
  type CategoryChange,
  type CategoryDetails,
  createCategory,
  type CreateCategoryError,
  deactivateCategory,
  type DeactivateCategoryError,
  editCategory,
  type EditCategoryError,
  listCategories,
} from "./categories";
export {
  changeProductPhoto,
  type ChangeProductPhotoError,
  createProduct,
  type CreateProductError,
  detailsInput,
  duplicateInput,
  editProduct,
  type EditProductError,
  listProducts,
  type NewProductInput,
  type Product,
  type ProductAttribute,
  type ProductHistoryEntry,
  type ProductDetails,
  type ProductDetailsInput,
  setProductSerialized,
  type SetProductSerializedError,
  setReferencePrice,
  type SetReferencePriceError,
} from "./products";
export { productSearch } from "./search";
export {
  isStoredSerials,
  normalizeSerial,
  unitSerials,
  type UnitSerialsError,
} from "./serials";
