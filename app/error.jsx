'use client';

import {Button} from '@/components/ui/button';
import {Card} from '@/components/ui/card';

export default function Error({retry}) {
  return <main className="cloud-shell"><Card className="cloud-card cloud-empty" role="alert"><h1>No se pudo cargar el análisis</h1><p>Comprueba la conexión y vuelve a intentarlo. Si estás revisando el reporte local, verifica que se haya importado correctamente.</p><Button className="mx-auto mt-6" onClick={retry}>Volver a intentar</Button></Card></main>;
}
