'use client';

export default function Error({retry}) {
  return <main><section className="panel content" role="alert"><h1>No se pudo cargar el análisis</h1><p>Comprueba que el reporte local se haya importado correctamente e inténtalo de nuevo.</p><button onClick={retry}>Volver a intentar</button></section></main>;
}
