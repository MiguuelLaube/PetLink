import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ongProfileSchema, passwordSchema, UF } from '@/schemas';
import { formatCnpj } from '@/lib/cnpj';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { friendlyError } from '@/services/helpers';
import { useCreateOng } from './hooks';

const schema = ongProfileSchema.extend({
  responsible: z.string().trim().min(3, 'Nome de quem responde pela ONG'),
  password: passwordSchema,
});
type In = z.input<typeof schema>;
type Out = z.output<typeof schema>;

/** O admin cria a conta da ONG (e-mail e senha de acesso + perfil). Ela já nasce aprovada. */
export function CreateOngModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateOng();
  const [error, setError] = useState('');
  const { register, handleSubmit, setValue, reset, formState: { errors } } = useForm<In, unknown, Out>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
  });

  const close = () => {
    setError('');
    reset();
    onClose();
  };

  const onSubmit = handleSubmit(async (d) => {
    setError('');
    try {
      await create.mutateAsync({ ...d, cnpj: formatCnpj(d.cnpj) });
      close();
    } catch (err) {
      setError(friendlyError(err));
    }
  });

  return (
    <Modal
      open={open}
      onClose={close}
      title="Nova ONG"
      description="A ONG já entra aprovada. Passe o e-mail e a senha de acesso para ela cadastrar os animais."
      size="lg"
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={close}>Cancelar</Button>
          <Button type="submit" form="form-nova-ong" loading={create.isPending} arrow>Criar ONG</Button>
        </div>
      }
    >
      <form id="form-nova-ong" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        {error && (
          <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm font-medium text-danger sm:col-span-2">
            {error}
          </p>
        )}
        <Input label="Nome da ONG" required error={errors.name?.message} {...register('name')} />
        <Input
          label="CNPJ"
          required
          inputMode="numeric"
          placeholder="00.000.000/0000-00"
          error={errors.cnpj?.message}
          {...register('cnpj', { onChange: (e) => setValue('cnpj', formatCnpj(e.target.value)) })}
        />
        <Input label="Responsável" required error={errors.responsible?.message} {...register('responsible')} />
        <Input label="Telefone / WhatsApp" type="tel" required error={errors.phone?.message} {...register('phone')} />
        <Input label="Endereço" required className="sm:col-span-2" placeholder="Rua, número - bairro" error={errors.address?.message} {...register('address')} />
        <Input label="Cidade" required error={errors.city?.message} {...register('city')} />
        <Select label="UF" required options={UF} placeholder="Escolha" error={errors.state?.message} {...register('state')} />
        <Textarea label="Sobre a ONG" required className="sm:col-span-2" rows={3} error={errors.description?.message} {...register('description')} />
        <Input label="E-mail de acesso da ONG" type="email" autoComplete="off" required error={errors.email?.message} {...register('email')} />
        <Input
          label="Senha inicial"
          type="text"
          autoComplete="new-password"
          required
          hint="Mínimo 8 caracteres, com letra e número. A ONG pode trocar depois."
          error={errors.password?.message}
          {...register('password')}
        />
      </form>
    </Modal>
  );
}
