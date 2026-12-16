/** What each kind of Business Event is called; an unknown kind shows as stored. */
const KINDS: Record<string, string> = {
  UserCreated: "Usuario creado",
  UserPinChanged: "PIN cambiado",
  UserRemoved: "Usuario quitado",
  ExpenseRecorded: "Gasto registrado",
  ExpenseVoided: "Gasto anulado",
  ExpenseThresholdSet: "Tope de gastos fijado",
  ReviewItemReviewed: "Revisión marcada",
  DeviceRevoked: "Teléfono desvinculado",
  ExpenseCategoryCreated: "Categoría de gasto creada",
  ExpenseCategoryRenamed: "Categoría de gasto renombrada",
  ExpenseCategoryDeactivated: "Categoría de gasto desactivada",
  TransferAccountCreated: "Cuenta creada",
  TransferAccountRenamed: "Cuenta renombrada",
  TransferAccountDeactivated: "Cuenta desactivada",
  CustomerRecorded: "Cliente registrado",
  CustomerEdited: "Cliente editado",
  CustomerAnonymized: "Cliente anonimizado",
  CashMovementRecorded: "Movimiento de caja registrado",
  CashMovementVoided: "Movimiento de caja anulado",
  PhotoTaken: "Foto adjunta",
  CategoryCreated: "Categoría creada",
  CategoryEdited: "Categoría editada",
  CategoryDeactivated: "Categoría desactivada",
  ProductCreated: "Producto creado",
  ProductEdited: "Producto editado",
  ProductPhotoChanged: "Foto de producto cambiada",
  ProductSerializedSet: "Serializado cambiado",
  ReferencePriceSet: "Precio de referencia fijado",
  StockCountRecorded: "Conteo de Stock registrado",
  StockCountConfirmed: "Conteo de Stock confirmado",
  StockCountLineDiscarded: "Ajuste de conteo descartado",
  StockAdjusted: "Stock ajustado",
  SaleRecorded: "Venta registrada",
  FiscalDocumentReferenceAdded: "Documento fiscal anotado",
  RegisterDeviceDesignated: "Teléfono de caja elegido",
  DailyCloseConfirmed: "Cierre del día confirmado",
};

/** What a kind of Business Event is called, for the Activity History and the Review List. */
export function kindLabel(kind: string) {
  return KINDS[kind] ?? kind;
}
