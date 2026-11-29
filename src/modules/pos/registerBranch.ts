import type { RegisterOption } from "./shift";

/**
 * RF-66: el empleado abre turno sólo en cajas de su sucursal (la base lo exige con
 * guard_cash_shift_branch). Un equipo puede haber quedado asignado a una caja de otra sucursal
 * (lo usaba alguien de allá): la pantalla avisa antes de abrir, también sin conexión, en vez
 * de dejar abrir un turno que la base va a rechazar. null = se puede abrir.
 */
export function registerBranchWarning({ isAdmin, workingBranchId, workingBranchLabel, register }: {
  isAdmin: boolean;
  workingBranchId: string | null;
  workingBranchLabel: string;
  register: RegisterOption;
}): string | null {
  if (isAdmin || !workingBranchId || !register.branchId) return null;
  if (register.branchId === workingBranchId) return null;
  const other = register.branchName || "otra sucursal";
  return `${register.name} es de ${other} y vos trabajás en ${workingBranchLabel}. Elegí una caja de tu sucursal con «Este equipo es otra caja», o pedile a administración que te asigne a ${other}.`;
}

/**
 * Por qué la caja no se habilita cuando en el equipo quedó un turno abierto que no corresponde.
 * A administración le pasa al cambiar de sucursal con su propio turno abierto: se le dice en qué
 * caja está y cómo volver, en vez de mandarla a «administración».
 */
export function blockedShiftMessage({ adminOwnShiftElsewhere, registerName }: {
  adminOwnShiftElsewhere: boolean;
  registerName: string;
}): string {
  if (adminOwnShiftElsewhere) {
    return `Tenés un turno abierto en ${registerName}, que es de otra sucursal. Elegí esa sucursal en el menú de arriba a la derecha para seguir vendiendo o cerrar el turno.`;
  }
  return "Hay un turno local de otra cuenta o sucursal. No se habilitó la venta para evitar operar una caja ajena. Administración debe revisar y cerrar el turno anterior.";
}
