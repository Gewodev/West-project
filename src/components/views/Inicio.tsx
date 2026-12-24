import { AgendaProvider } from '../home/data/agenda';
import { HomeConfigProvider } from '../home/HomeConfig';
import { HomePage } from '../home/HomePage';

export default function Inicio() {
  return (
    <HomeConfigProvider>
      <AgendaProvider>
        <HomePage />
      </AgendaProvider>
    </HomeConfigProvider>
  );
}
